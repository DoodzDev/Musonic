//! The console's « Extensions » page (ADR-030, ADR-032): extensions added by address (a program
//! of their own) or as a `.musonic` file run by the server, their order, state, settings and
//! response times. Every change reloads the provider chain, without a restart.
//!
//! | Route | |
//! |---|---|
//! | `GET /v1/admin/extensions` | Every extension, in order, with its live state |
//! | `POST /v1/admin/extensions` | `{url}`: reads the manifest there, adds it last, returns its token once (none with `auth.register`) |
//! | `POST /v1/admin/extensions/package?install=` | A `.musonic` file (body, `application/octet-stream`): what it is and asks for; installed (or updated) with `install=true` |
//! | `POST /v1/admin/extensions/package-url` | `{url, install}`: the same, the file downloaded from an `https://` address |
//! | `POST /v1/admin/extensions/{id}/rollback` | A `.musonic` extension back to the version before |
//! | `GET /v1/admin/extensions/{id}/settings` | Its Settings fields and values (secrets: only whether they are set) |
//! | `PUT /v1/admin/extensions/{id}/settings` | `{values}`: checked by the extension, kept if it accepts them |
//! | `PATCH /v1/admin/extensions/{id}` | `{enabled}` |
//! | `PUT /v1/admin/extensions/order` | `{ids}`: the new order |
//! | `POST /v1/admin/extensions/{id}/token` | A new token, returned once |
//! | `POST /v1/admin/extensions/{id}/refresh` | Reads the manifest again (a `.musonic` from an address: downloads it again) |
//! | `DELETE /v1/admin/extensions/{id}` | Removes it |

use axum::{
    Json, Router,
    body::Bytes,
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{HeaderMap, StatusCode, header},
    routing::{get, patch, post, put},
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use ts_rs::TS;

use super::{ApiError, Auth, Reply};
use crate::{
    extension_registry::{self as registry, Installed, Kind, Live},
    journal::Entry,
    providers::{
        extension::{self, Probe, SettingType},
        wasm,
    },
    server::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/v1/admin/extensions", get(list).post(add))
        .route("/v1/admin/extensions/order", put(reorder))
        .route("/v1/admin/extensions/{id}", patch(change).delete(remove))
        .route("/v1/admin/extensions/{id}/token", post(new_token))
        .route("/v1/admin/extensions/{id}/refresh", post(refresh))
        .route(
            "/v1/admin/extensions/package",
            post(package).layer(DefaultBodyLimit::max(wasm::MAX_PACKAGE + 1024)),
        )
        .route("/v1/admin/extensions/package-url", post(package_url))
        .route("/v1/admin/extensions/{id}/rollback", post(rollback))
        .route(
            "/v1/admin/extensions/{id}/settings",
            get(settings_of).put(save_settings),
        )
}

fn admin(auth: &Auth) -> Result<(), ApiError> {
    if auth.user.is_admin {
        Ok(())
    } else {
        Err(ApiError::forbidden())
    }
}

fn not_found() -> ApiError {
    ApiError(StatusCode::NOT_FOUND, "no such extension".into())
}

/// An extension, as the console shows it.
#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ExtensionInfo {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: Option<String>,
    pub author: Option<String>,
    pub homepage: Option<String>,
    pub license: Option<String>,
    pub url: String,
    /// `http`: a program the server calls by address; `wasm`: a `.musonic` file it runs.
    pub kind: String,
    pub enabled: bool,
    /// May its files be imported into the library.
    pub imports: bool,
    /// What it does: `audio.resolve`, `settings`, `playlists.import`…
    pub capabilities: Vec<String>,
    /// The domains a `.musonic` extension may call.
    pub network: Vec<String>,
    /// The playlist addresses it reads.
    pub playlist_patterns: Vec<String>,
    /// Whether it has a Settings page, and whether a required field is still empty.
    pub has_settings: bool,
    pub settings_missing: bool,
    /// The version kept before this one (a `.musonic` extension can go back to it).
    pub previous_version: Option<String>,
    /// Memory held by a `.musonic` extension's instances kept ready, in bytes.
    #[ts(type = "number | null")]
    pub memory_bytes: Option<u64>,
    /// `ok`, `degraded`, `credentials_expired`, `token_refused`, `unreachable` or `disabled`.
    pub state: String,
    /// What the extension or the server says about that state.
    pub message: Option<String>,
    /// The last problem met while playing (cleared when it serves again).
    pub alert: Option<String>,
    /// Median and 95th percentile of the last resolve times, in milliseconds.
    #[ts(type = "number | null")]
    pub latency_p50_ms: Option<u64>,
    #[ts(type = "number | null")]
    pub latency_p95_ms: Option<u64>,
    /// How many resolve times those come from (since the server started).
    pub resolves: u32,
    #[ts(type = "number")]
    pub added_at: i64,
}

/// What `POST /v1/admin/extensions` and `…/token` answer: the token, shown once; empty when
/// the extension gave its own (`auth.register`): nothing to copy.
#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ExtensionToken {
    pub id: String,
    pub name: String,
    pub token: String,
    pub registered: bool,
}

/// What a `.musonic` file is and asks for, shown before it is installed.
#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PackagePreview {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: Option<String>,
    pub author: Option<String>,
    pub homepage: Option<String>,
    pub license: Option<String>,
    pub capabilities: Vec<String>,
    /// The domains it may call: nothing else is reachable.
    pub network: Vec<String>,
    pub playlist_patterns: Vec<String>,
    pub has_settings: bool,
    /// The version installed now, when this file updates it (its settings are kept).
    pub installed_version: Option<String>,
    /// Size of the file, in bytes.
    #[ts(type = "number")]
    pub size: u64,
    /// True once installed (`install=true`).
    pub installed: bool,
}

/// A Settings field and its value, as the console draws it.
#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SettingInfo {
    pub key: String,
    /// The label and help in the console's language (`lang` of the request, else English,
    /// else the first one).
    pub label: String,
    pub help: Option<String>,
    /// `text`, `secret`, `number`, `boolean`, `select` or `url`.
    #[serde(rename = "type")]
    #[ts(rename = "type")]
    pub kind: String,
    pub required: bool,
    /// The value saved (never for a secret), else the default.
    pub value: Option<String>,
    /// For a secret: whether one is saved.
    pub set: bool,
    pub options: Vec<SettingChoice>,
}

#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SettingChoice {
    pub value: String,
    pub label: String,
}

/// A value refused, shown under its field (`key` empty: under the form).
#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SettingError {
    pub key: String,
    pub message: String,
}

/// The language of the console asking (`?lang=`, else `Accept-Language`), as extensions get it:
/// names, descriptions and the extensions' own messages follow it when they can.
pub struct Language(pub String);

impl<S: Send + Sync> axum::extract::FromRequestParts<S> for Language {
    type Rejection = std::convert::Infallible;

    async fn from_request_parts(
        parts: &mut axum::http::request::Parts,
        _: &S,
    ) -> Result<Self, Self::Rejection> {
        let query = parts.uri.query().unwrap_or_default();
        let asked = query
            .split('&')
            .find_map(|kv| kv.strip_prefix("lang="))
            .map(str::to_owned)
            .or_else(|| {
                parts
                    .headers
                    .get(header::ACCEPT_LANGUAGE)
                    .and_then(|v| v.to_str().ok())
                    .map(str::to_owned)
            })
            .unwrap_or_default();
        Ok(Language(extension::language_code(&asked)))
    }
}

async fn info(state: &AppState, lang: &str, row: Installed) -> ExtensionInfo {
    let live = if row.enabled {
        state.extensions.get(&row.id).await
    } else {
        None
    };
    let (status, message) = match &live {
        None if !row.enabled => ("disabled", None),
        None => (
            "unreachable",
            Some("not loaded: see the server's logs".to_owned()),
        ),
        Some(ext) => match ext.probe(lang).await {
            Probe::Ok => ("ok", None),
            Probe::Degraded(m) => ("degraded", Some(m)),
            Probe::CredentialsExpired(m) => ("credentials_expired", Some(m)),
            Probe::TokenRefused => ("token_refused", None),
            Probe::Unreachable(m) => ("unreachable", Some(m)),
        },
    };
    let (p50, p95, count) = live.as_ref().map_or((None, None, 0), |e| e.latency());
    let settings_missing = !row.manifest.settings.is_empty() && {
        let saved = registry::settings_of(&state.users, &row.settings).unwrap_or_default();
        row.manifest.settings.iter().any(|f| {
            f.required
                && f.default.is_none()
                && !saved.iter().any(|(k, v)| *k == f.key && !v.is_empty())
        })
    };
    let previous_version = (row.kind == Kind::Wasm)
        .then(|| previous_manifest(state, &row.id).map(|m| m.version))
        .flatten();
    let memory_bytes = match &live {
        Some(Live::Wasm(e)) => Some(e.memory() as u64),
        _ => None,
    };
    let m = row.manifest;
    ExtensionInfo {
        memory_bytes,
        kind: row.kind.as_str().to_owned(),
        capabilities: m.capabilities.clone(),
        network: m
            .permissions
            .as_ref()
            .map(|p| p.network.clone())
            .unwrap_or_default(),
        playlist_patterns: m
            .playlists
            .as_ref()
            .map(|p| p.url_patterns.clone())
            .unwrap_or_default(),
        has_settings: !m.settings.is_empty(),
        settings_missing,
        previous_version,
        alert: state
            .provider_health
            .alerts()
            .get(extension::provider_id(&row.id).as_str())
            .cloned(),
        id: row.id,
        imports: m.audio.as_ref().is_none_or(|a| a.imports),
        name: m.name_in(lang),
        description: m.description_in(lang),
        license: m.license_in(lang),
        version: m.version,
        author: m.author,
        homepage: m.homepage,
        url: row.url,
        enabled: row.enabled,
        state: status.to_owned(),
        message: message.filter(|m| !m.is_empty()),
        latency_p50_ms: p50.map(|d| d.as_millis() as u64),
        latency_p95_ms: p95.map(|d| d.as_millis() as u64),
        resolves: count as u32,
        added_at: row.added_at,
    }
}

async fn reload(state: &AppState) -> Result<(), ApiError> {
    state
        .extensions
        .reload(&state.db, &state.users, &state.providers)
        .await?;
    Ok(())
}

async fn list(State(state): State<AppState>, auth: Auth, Language(lang): Language) -> Reply {
    admin(&auth)?;
    let rows = registry::list(&state.db).await?;
    // Each probe waits at most 1 s: asked all at once.
    let out: Vec<ExtensionInfo> =
        futures_util::future::join_all(rows.into_iter().map(|r| info(&state, &lang, r))).await;
    Ok(Json(json!(out)))
}

#[derive(Deserialize)]
struct NewExtension {
    url: String,
}

async fn add(State(state): State<AppState>, auth: Auth, Json(body): Json<NewExtension>) -> Reply {
    admin(&auth)?;
    let (url, manifest) = extension::fetch_manifest(&body.url)
        .await
        .map_err(|e| ApiError(StatusCode::UNPROCESSABLE_ENTITY, format!("{e:#}")))?;
    // An extension that gives its own token: nothing for the administrator to copy.
    let registered = manifest.has(extension::AUTH_REGISTER);
    let token = if registered {
        extension::register(&url, "Musonic Server")
            .await
            .map_err(|e| ApiError(StatusCode::UNPROCESSABLE_ENTITY, format!("{e:#}")))?
    } else {
        extension::new_token()
    };
    let sealed = state.users.seal(&token)?;
    if registry::get(&state.db, &manifest.id).await?.is_some() {
        return Err(ApiError(
            StatusCode::CONFLICT,
            format!("the extension {} is already added", manifest.id),
        ));
    }
    if registry::add(&state.db, &url, &sealed, &manifest)
        .await
        .is_err()
    {
        return Err(ApiError(
            StatusCode::CONFLICT,
            format!("the extension {} is already added", manifest.id),
        ));
    }
    reload(&state).await?;
    state.journal.log(
        Entry::new("extension.added")
            .by_admin(&auth.user.username)
            .target(&manifest.id),
    );
    Ok(Json(json!(ExtensionToken {
        id: manifest.id,
        name: manifest.name,
        token: if registered { String::new() } else { token },
        registered,
    })))
}

#[derive(Deserialize)]
struct Change {
    enabled: Option<bool>,
}

async fn change(
    State(state): State<AppState>,
    auth: Auth,
    Path(id): Path<String>,
    Json(body): Json<Change>,
) -> Reply {
    admin(&auth)?;
    if !registry::update(&state.db, &id, body.enabled, None, None).await? {
        return Err(not_found());
    }
    reload(&state).await?;
    if let Some(on) = body.enabled {
        state.journal.log(
            Entry::new(if on {
                "extension.enabled"
            } else {
                "extension.disabled"
            })
            .by_admin(&auth.user.username)
            .target(&id),
        );
    }
    Ok(Json(json!({})))
}

#[derive(Deserialize)]
struct Order {
    ids: Vec<String>,
}

async fn reorder(State(state): State<AppState>, auth: Auth, Json(body): Json<Order>) -> Reply {
    admin(&auth)?;
    registry::reorder(&state.db, body.ids).await?;
    reload(&state).await?;
    Ok(Json(json!({})))
}

async fn new_token(State(state): State<AppState>, auth: Auth, Path(id): Path<String>) -> Reply {
    admin(&auth)?;
    let Some(row) = registry::get(&state.db, &id).await? else {
        return Err(not_found());
    };
    if row.kind == Kind::Wasm {
        return Err(ApiError::bad("a .musonic extension has no token"));
    }
    let token = extension::new_token();
    let sealed = state.users.seal(&token)?;
    registry::update(&state.db, &id, None, Some(sealed), None).await?;
    reload(&state).await?;
    state.journal.log(
        Entry::new("extension.token")
            .by_admin(&auth.user.username)
            .target(&id),
    );
    Ok(Json(json!(ExtensionToken {
        id,
        name: row.manifest.name,
        token,
        registered: false,
    })))
}

async fn refresh(
    State(state): State<AppState>,
    auth: Auth,
    Path(id): Path<String>,
    Language(lang): Language,
) -> Reply {
    admin(&auth)?;
    let Some(row) = registry::get(&state.db, &id).await? else {
        return Err(not_found());
    };
    if row.kind == Kind::Wasm {
        // From an address: downloaded again (an update when it changed there).
        if !row.url.starts_with("https://") {
            return Err(ApiError::bad(
                "this extension came from a file: drop its new version on the page",
            ));
        }
        let bytes = download(&row.url).await?;
        let (preview, _) = install(&state, &auth, &bytes, &row.url, true, Some(&id), &lang).await?;
        let _ = preview;
        return Ok(Json(json!(
            info(
                &state,
                &lang,
                registry::get(&state.db, &id).await?.ok_or_else(not_found)?
            )
            .await
        )));
    }
    let (_, manifest) = extension::fetch_manifest(&row.url)
        .await
        .map_err(|e| ApiError(StatusCode::UNPROCESSABLE_ENTITY, format!("{e:#}")))?;
    if manifest.id != id {
        return Err(ApiError(
            StatusCode::CONFLICT,
            format!(
                "this address now serves another extension ({})",
                manifest.id
            ),
        ));
    }
    registry::update(&state.db, &id, None, None, Some(&manifest)).await?;
    reload(&state).await?;
    state.provider_health.clear(&extension::provider_id(&id));
    Ok(Json(json!(
        info(
            &state,
            &lang,
            registry::get(&state.db, &id).await?.ok_or_else(not_found)?
        )
        .await
    )))
}

async fn remove(State(state): State<AppState>, auth: Auth, Path(id): Path<String>) -> Reply {
    admin(&auth)?;
    let row = registry::get(&state.db, &id).await?;
    if !registry::remove(&state.db, &id).await? {
        return Err(not_found());
    }
    reload(&state).await?;
    if row.is_some_and(|r| r.kind == Kind::Wasm) {
        // Its files go with it (its settings went with the row).
        let _ = std::fs::remove_file(state.extensions.package_path(&id));
        let _ = std::fs::remove_file(state.extensions.previous_path(&id));
        if let Ok(rt) = state.extensions.runtime() {
            rt.forget(&id);
        }
    }
    state.journal.log(
        Entry::new("extension.removed")
            .by_admin(&auth.user.username)
            .target(&id),
    );
    Ok(Json(json!({})))
}

/// The manifest of the version kept before the current one, if any.
fn previous_manifest(state: &AppState, id: &str) -> Option<extension::Manifest> {
    let bytes = std::fs::read(state.extensions.previous_path(id)).ok()?;
    wasm::read_package(&bytes).ok().map(|p| p.manifest)
}

fn unprocessable(e: anyhow::Error) -> ApiError {
    ApiError(StatusCode::UNPROCESSABLE_ENTITY, format!("{e:#}"))
}

fn preview_of(
    p: &wasm::Package,
    installed: Option<&Installed>,
    size: usize,
    lang: &str,
) -> PackagePreview {
    let m = &p.manifest;
    PackagePreview {
        id: m.id.clone(),
        name: m.name_in(lang),
        version: m.version.clone(),
        description: m.description_in(lang),
        author: m.author.clone(),
        homepage: m.homepage.clone(),
        license: m.license_in(lang),
        capabilities: m.capabilities.clone(),
        network: m
            .permissions
            .as_ref()
            .map(|p| p.network.clone())
            .unwrap_or_default(),
        playlist_patterns: m
            .playlists
            .as_ref()
            .map(|p| p.url_patterns.clone())
            .unwrap_or_default(),
        has_settings: !m.settings.is_empty(),
        installed_version: installed.map(|i| i.manifest.version.clone()),
        size: size as u64,
        installed: false,
    }
}

/// Writes `bytes` to `path` whole or not at all.
fn write_atomically(path: &std::path::Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("part");
    std::fs::write(&tmp, bytes)?;
    std::fs::rename(&tmp, path)
}

/// Reads a `.musonic` file and, with `install`, installs it or replaces the version in place
/// (keeping the one before and the settings). `only`: the id it must have (an update).
async fn install(
    state: &AppState,
    auth: &Auth,
    bytes: &[u8],
    source: &str,
    install: bool,
    only: Option<&str>,
    lang: &str,
) -> Result<(PackagePreview, Option<Installed>), ApiError> {
    let package = wasm::read_package(bytes).map_err(unprocessable)?;
    let id = package.manifest.id.clone();
    if only.is_some_and(|o| o != id) {
        return Err(ApiError(
            StatusCode::CONFLICT,
            format!("this file is another extension ({id})"),
        ));
    }
    let existing = registry::get(&state.db, &id).await?;
    if existing.as_ref().is_some_and(|e| e.kind == Kind::Http) {
        return Err(ApiError(
            StatusCode::CONFLICT,
            format!("{id} is already added by address: remove it first"),
        ));
    }
    let mut preview = preview_of(&package, existing.as_ref(), bytes.len(), lang);
    // Compiled now (and kept): a file the server cannot run is refused before anything changes.
    let started = std::time::Instant::now();
    let loaded = {
        let ext = state.extensions.clone();
        let p = wasm::Package {
            manifest: package.manifest.clone(),
            component: package.component,
        };
        tokio::task::spawn_blocking(move || ext.load_package(&p).map(|_| ()))
            .await
            .map_err(|e| ApiError::from(anyhow::anyhow!("{e}")))?
    };
    loaded.map_err(unprocessable)?;
    tracing::debug!(extension = %id, ms = started.elapsed().as_millis() as u64, "package checked");
    if !install {
        return Ok((preview, existing));
    }
    let path = state.extensions.package_path(&id);
    if existing.is_some() && path.exists() {
        std::fs::rename(&path, state.extensions.previous_path(&id))
            .map_err(|e| ApiError::from(anyhow::Error::from(e)))?;
    }
    write_atomically(&path, bytes).map_err(|e| ApiError::from(anyhow::Error::from(e)))?;
    if existing.is_some() {
        registry::update_package(&state.db, &id, source, &package.manifest).await?;
    } else {
        registry::add_kind(&state.db, Kind::Wasm, source, "", &package.manifest).await?;
    }
    reload(state).await?;
    state.provider_health.clear(&extension::provider_id(&id));
    state.journal.log(
        Entry::new(if existing.is_some() {
            "extension.updated"
        } else {
            "extension.installed"
        })
        .by_admin(&auth.user.username)
        .target(&id),
    );
    preview.installed = true;
    Ok((preview, existing))
}

#[derive(Deserialize)]
struct InstallQuery {
    #[serde(default)]
    install: bool,
}

async fn package(
    State(state): State<AppState>,
    auth: Auth,
    Query(q): Query<InstallQuery>,
    Language(lang): Language,
    headers: HeaderMap,
    body: Bytes,
) -> Reply {
    admin(&auth)?;
    let octets = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.starts_with("application/octet-stream"));
    if !octets {
        return Err(ApiError::bad("send the file as application/octet-stream"));
    }
    let (preview, _) = install(&state, &auth, &body, "file", q.install, None, &lang).await?;
    Ok(Json(json!(preview)))
}

#[derive(Deserialize)]
struct PackageUrl {
    url: String,
    #[serde(default)]
    install: bool,
}

/// Downloads a `.musonic` file from an `https://` address (at most [`wasm::MAX_PACKAGE`]).
async fn download(url: &str) -> Result<Vec<u8>, ApiError> {
    use futures_util::StreamExt;
    let url = url.trim();
    if !url.starts_with("https://") {
        return Err(ApiError::bad("an https:// address is expected"));
    }
    let http = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(10))
        .timeout(std::time::Duration::from_secs(120))
        .redirect(reqwest::redirect::Policy::custom(|a| {
            if a.previous().len() >= 5 || a.url().scheme() != "https" {
                a.stop()
            } else {
                a.follow()
            }
        }))
        .build()
        .map_err(|e| ApiError::from(anyhow::Error::from(e)))?;
    let res = http
        .get(url)
        .send()
        .await
        .map_err(|e| ApiError(StatusCode::BAD_GATEWAY, format!("download: {e}")))?;
    if !res.status().is_success() {
        return Err(ApiError(
            StatusCode::BAD_GATEWAY,
            format!("download: HTTP {}", res.status()),
        ));
    }
    if res
        .content_length()
        .is_some_and(|l| l > wasm::MAX_PACKAGE as u64)
    {
        return Err(ApiError::bad("the file is too large"));
    }
    let mut out = Vec::new();
    let mut stream = res.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk =
            chunk.map_err(|e| ApiError(StatusCode::BAD_GATEWAY, format!("download: {e}")))?;
        if out.len() + chunk.len() > wasm::MAX_PACKAGE {
            return Err(ApiError::bad("the file is too large"));
        }
        out.extend_from_slice(&chunk);
    }
    Ok(out)
}

async fn package_url(
    State(state): State<AppState>,
    auth: Auth,
    Language(lang): Language,
    Json(body): Json<PackageUrl>,
) -> Reply {
    admin(&auth)?;
    let bytes = download(&body.url).await?;
    let (preview, _) = install(
        &state,
        &auth,
        &bytes,
        body.url.trim(),
        body.install,
        None,
        &lang,
    )
    .await?;
    Ok(Json(json!(preview)))
}

async fn rollback(
    State(state): State<AppState>,
    auth: Auth,
    Path(id): Path<String>,
    Language(lang): Language,
) -> Reply {
    admin(&auth)?;
    let Some(row) = registry::get(&state.db, &id).await? else {
        return Err(not_found());
    };
    let (current, previous) = (
        state.extensions.package_path(&id),
        state.extensions.previous_path(&id),
    );
    if row.kind != Kind::Wasm || !previous.exists() {
        return Err(ApiError::bad("no version to go back to"));
    }
    let bytes = std::fs::read(&previous).map_err(|e| ApiError::from(anyhow::Error::from(e)))?;
    let package = wasm::read_package(&bytes).map_err(unprocessable)?;
    // The two versions swap places: going back again returns to this one.
    let swap = current.with_extension("swap");
    let io = |e: std::io::Error| ApiError::from(anyhow::Error::from(e));
    std::fs::rename(&current, &swap).map_err(io)?;
    std::fs::rename(&previous, &current).map_err(io)?;
    std::fs::rename(&swap, &previous).map_err(io)?;
    registry::update_package(&state.db, &id, &row.url, &package.manifest).await?;
    reload(&state).await?;
    state.provider_health.clear(&extension::provider_id(&id));
    state.journal.log(
        Entry::new("extension.rolled_back")
            .by_admin(&auth.user.username)
            .target(&id),
    );
    Ok(Json(json!(
        info(
            &state,
            &lang,
            registry::get(&state.db, &id).await?.ok_or_else(not_found)?
        )
        .await
    )))
}

#[derive(Deserialize)]
struct Lang {
    #[serde(default)]
    lang: Option<String>,
}

fn text_in(t: &extension::Text, lang: Option<&str>) -> String {
    match t {
        extension::Text::Plain(s) => s.clone(),
        extension::Text::ByLanguage(m) => lang
            .and_then(|l| m.get(l).or_else(|| m.get(l.split('-').next().unwrap_or(l))))
            .or_else(|| m.get("en"))
            .or_else(|| m.values().next())
            .cloned()
            .unwrap_or_default(),
    }
}

async fn settings_of(
    State(state): State<AppState>,
    auth: Auth,
    Path(id): Path<String>,
    Query(q): Query<Lang>,
) -> Reply {
    admin(&auth)?;
    let Some(row) = registry::get(&state.db, &id).await? else {
        return Err(not_found());
    };
    let saved = registry::settings_of(&state.users, &row.settings)?;
    let lang = q.lang.as_deref();
    let fields: Vec<SettingInfo> = row
        .manifest
        .settings
        .iter()
        .map(|f| {
            let value = saved
                .iter()
                .find(|(k, _)| *k == f.key)
                .map(|(_, v)| v.clone());
            let secret = f.kind == SettingType::Secret;
            SettingInfo {
                key: f.key.clone(),
                label: text_in(&f.label, lang),
                help: f.help.as_ref().map(|h| text_in(h, lang)),
                kind: serde_json::to_value(f.kind)
                    .ok()
                    .and_then(|v| v.as_str().map(str::to_owned))
                    .unwrap_or_default(),
                required: f.required,
                set: value.as_ref().is_some_and(|v| !v.is_empty()),
                value: if secret {
                    None
                } else {
                    value.or_else(|| f.default.clone())
                },
                options: f
                    .options
                    .iter()
                    .map(|o| SettingChoice {
                        value: o.value.clone(),
                        label: text_in(&o.label, lang),
                    })
                    .collect(),
            }
        })
        .collect();
    Ok(Json(json!({ "fields": fields })))
}

#[derive(Deserialize)]
struct NewSettings {
    /// A secret left out keeps the value saved; an empty string clears a field.
    values: std::collections::BTreeMap<String, String>,
}

async fn save_settings(
    State(state): State<AppState>,
    auth: Auth,
    Path(id): Path<String>,
    Language(lang): Language,
    Json(body): Json<NewSettings>,
) -> Reply {
    admin(&auth)?;
    let Some(row) = registry::get(&state.db, &id).await? else {
        return Err(not_found());
    };
    if row.manifest.settings.is_empty() {
        return Err(ApiError::bad("this extension has no settings"));
    }
    let saved = registry::settings_of(&state.users, &row.settings)?;
    let mut values = Vec::new();
    let mut errors = Vec::new();
    for f in &row.manifest.settings {
        let v = match body.values.get(&f.key) {
            Some(v) => v.trim().to_owned(),
            None => saved
                .iter()
                .find(|(k, _)| *k == f.key)
                .map(|(_, v)| v.clone())
                .unwrap_or_default(),
        };
        if let Err(message) = f.accepts(&v) {
            errors.push(SettingError {
                key: f.key.clone(),
                message,
            });
        }
        values.push((f.key.clone(), v));
    }
    let refused = |errors: Vec<SettingError>| {
        let message = errors
            .iter()
            .map(|e| format!("{}: {}", e.key, e.message))
            .collect::<Vec<_>>()
            .join("; ");
        Ok(Json(
            json!({ "ok": false, "errors": errors, "message": message }),
        ))
    };
    if !errors.is_empty() {
        return refused(errors);
    }
    let Some(live) = state.extensions.get(&id).await else {
        return Err(ApiError::bad(
            "enable the extension first: it checks its settings",
        ));
    };
    let checked: Result<_, anyhow::Error> = live.configure(values.clone(), &lang).await;
    match checked.map_err(unprocessable)? {
        Err(fields) => refused(
            fields
                .into_iter()
                .map(|f| SettingError {
                    key: f.key,
                    message: f.message,
                })
                .collect(),
        ),
        Ok(()) => {
            let sealed = registry::seal_settings(&state.users, &values)?;
            registry::set_settings(&state.db, &id, &sealed).await?;
            if let Live::Http(e) = &live {
                e.set_settings(values);
            }
            state.provider_health.clear(&extension::provider_id(&id));
            state.journal.log(
                Entry::new("extension.settings")
                    .by_admin(&auth.user.username)
                    .target(&id),
            );
            Ok(Json(json!({ "ok": true, "errors": [] })))
        }
    }
}

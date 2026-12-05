//! The console's « Extensions » page (ADR-030): audio extensions added by address, their token,
//! order, state and response times. Every change reloads the provider chain, without a restart.
//!
//! | Route | |
//! |---|---|
//! | `GET /v1/admin/extensions` | Every extension, in order, with its live state |
//! | `POST /v1/admin/extensions` | `{url}`: reads the manifest there, adds it last, returns its token once |
//! | `PATCH /v1/admin/extensions/{id}` | `{enabled}` |
//! | `PUT /v1/admin/extensions/order` | `{ids}`: the new order |
//! | `POST /v1/admin/extensions/{id}/token` | A new token, returned once |
//! | `POST /v1/admin/extensions/{id}/refresh` | Reads the manifest again |
//! | `DELETE /v1/admin/extensions/{id}` | Removes it |

use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    routing::{get, patch, post, put},
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use ts_rs::TS;

use super::{ApiError, Auth, Reply};
use crate::{
    extension_registry::{self as registry, Installed},
    journal::Entry,
    providers::extension::{self, Probe},
    server::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/v1/admin/extensions", get(list).post(add))
        .route("/v1/admin/extensions/order", put(reorder))
        .route("/v1/admin/extensions/{id}", patch(change).delete(remove))
        .route("/v1/admin/extensions/{id}/token", post(new_token))
        .route("/v1/admin/extensions/{id}/refresh", post(refresh))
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
    pub enabled: bool,
    /// May its files be imported into the library.
    pub imports: bool,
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

/// What `POST /v1/admin/extensions` and `…/token` answer: the token, shown once.
#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ExtensionToken {
    pub id: String,
    pub name: String,
    pub token: String,
}

async fn info(state: &AppState, row: Installed) -> ExtensionInfo {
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
        Some(ext) => match ext.probe().await {
            Probe::Ok => ("ok", None),
            Probe::Degraded(m) => ("degraded", Some(m)),
            Probe::CredentialsExpired(m) => ("credentials_expired", Some(m)),
            Probe::TokenRefused => ("token_refused", None),
            Probe::Unreachable(m) => ("unreachable", Some(m)),
        },
    };
    let (p50, p95, count) = live.as_ref().map_or((None, None, 0), |e| e.latency());
    let m = row.manifest;
    ExtensionInfo {
        alert: state
            .provider_health
            .alerts()
            .get(extension::provider_id(&row.id).as_str())
            .cloned(),
        id: row.id,
        imports: m.audio.as_ref().is_none_or(|a| a.imports),
        name: m.name,
        version: m.version,
        description: m.description,
        author: m.author,
        homepage: m.homepage,
        license: m.license,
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

async fn list(State(state): State<AppState>, auth: Auth) -> Reply {
    admin(&auth)?;
    let rows = registry::list(&state.db).await?;
    // Each probe waits at most 1 s: asked all at once.
    let out: Vec<ExtensionInfo> =
        futures_util::future::join_all(rows.into_iter().map(|r| info(&state, r))).await;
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
    let token = extension::new_token();
    let sealed = state.users.seal(&token)?;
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
        token,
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
    })))
}

async fn refresh(State(state): State<AppState>, auth: Auth, Path(id): Path<String>) -> Reply {
    admin(&auth)?;
    let Some(row) = registry::get(&state.db, &id).await? else {
        return Err(not_found());
    };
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
            registry::get(&state.db, &id).await?.ok_or_else(not_found)?
        )
        .await
    )))
}

async fn remove(State(state): State<AppState>, auth: Auth, Path(id): Path<String>) -> Reply {
    admin(&auth)?;
    if !registry::remove(&state.db, &id).await? {
        return Err(not_found());
    }
    reload(&state).await?;
    state.journal.log(
        Entry::new("extension.removed")
            .by_admin(&auth.user.username)
            .target(&id),
    );
    Ok(Json(json!({})))
}

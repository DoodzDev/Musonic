//! Subsonic / OpenSubsonic API (`/rest/<endpoint>[.view]`).
//!
//! Parameters come from the query string or a form body (OpenSubsonic `formPost`). Every call is
//! authenticated with one of: `u` + `p` (password, or `enc:` + hex), `u` + `t` + `s` (legacy
//! token, see [`crate::users`]), or `apiKey` (OpenSubsonic). Answers are XML by default, JSON
//! with `f=json`, JSONP with `f=jsonp` + `callback`.

mod annotations;
mod browse;
mod cache;
mod discover;
pub(crate) mod media;
mod model;
mod musonic;
mod online;
pub mod playlists;
mod podcasts;
mod queue;
mod radio;
mod recent;
mod search;
mod stats;
mod system;
mod transcoded;
mod xml;

pub use annotations::NowPlaying;
pub use cache::{Answer, AnswerCache, Snapshot};
pub(crate) use media::ffmpeg_bin;
pub use model::iso_date;
pub use transcoded::dir as transcoded_dir;

use std::net::SocketAddr;

use axum::{
    Extension, Router,
    body::Bytes,
    extract::{ConnectInfo, Path, RawQuery, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
    routing::any,
};
use serde_json::{Map, Value, json};

use crate::{
    server::AppState,
    users::{AuthError, User},
};

/// Subsonic API version implemented.
pub const API_VERSION: &str = "1.16.1";

/// Subsonic error codes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Code {
    Generic = 0,
    MissingParameter = 10,
    ClientTooOld = 20,
    ServerTooOld = 30,
    WrongCredentials = 40,
    TokenAuthNotSupported = 41,
    AuthMechanismNotSupported = 42,
    ConflictingAuth = 43,
    InvalidApiKey = 44,
    NotAuthorized = 50,
    TrialOver = 60,
    NotFound = 70,
}

#[derive(Debug)]
pub struct ApiError {
    pub code: Code,
    pub message: String,
}

impl ApiError {
    pub fn new(code: Code, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn missing(name: &str) -> Self {
        Self::new(
            Code::MissingParameter,
            format!("Required parameter is missing: {name}"),
        )
    }

    pub fn not_found(what: &str) -> Self {
        Self::new(Code::NotFound, format!("{what} not found"))
    }

    pub fn forbidden() -> Self {
        Self::new(
            Code::NotAuthorized,
            "The user is not authorized for the given operation",
        )
    }
}

impl From<anyhow::Error> for ApiError {
    fn from(e: anyhow::Error) -> Self {
        tracing::error!("subsonic: {e:#}");
        Self::new(Code::Generic, "Internal error")
    }
}

pub type Reply = Result<Map<String, Value>, ApiError>;

/// Parameters that are always ids. `artist` is a name for `getLyrics`, an id for
/// `getMusonicHomeMore`: that route converts it itself.
const ID_PARAMS: [&str; 8] = [
    "id",
    "albumId",
    "artistId",
    "songId",
    "songIdToAdd",
    "playlistId",
    "current",
    "song",
];

/// Request parameters, in order, repeated keys kept (`id=1&id=2`).
#[derive(Debug, Default, Clone)]
pub struct Params(Vec<(String, String)>);

impl Params {
    fn parse(query: Option<&str>, body: &[u8]) -> Self {
        let mut all = Vec::new();
        for part in [query.unwrap_or_default().as_bytes(), body] {
            all.extend(form_urlencoded(part));
        }
        // Ids kept by clients from before short ids (ADR-026) become the current ones here.
        for (k, v) in &mut all {
            if ID_PARAMS.contains(&k.as_str())
                && let std::borrow::Cow::Owned(short) = crate::ids::shorten(v)
            {
                *v = short;
            }
        }
        Self(all)
    }

    pub fn get(&self, name: &str) -> Option<&str> {
        self.0
            .iter()
            .find(|(k, _)| k == name)
            .map(|(_, v)| v.as_str())
    }

    pub fn require(&self, name: &str) -> Result<&str, ApiError> {
        self.get(name)
            .filter(|v| !v.is_empty())
            .ok_or_else(|| ApiError::missing(name))
    }

    pub fn all(&self, name: &str) -> Vec<&str> {
        self.0
            .iter()
            .filter(|(k, _)| k == name)
            .map(|(_, v)| v.as_str())
            .collect()
    }

    pub fn has(&self, name: &str) -> bool {
        self.get(name).is_some()
    }
}

fn form_urlencoded(input: &[u8]) -> Vec<(String, String)> {
    fn decode(s: &[u8]) -> String {
        let mut out = Vec::with_capacity(s.len());
        let mut i = 0;
        while i < s.len() {
            match s[i] {
                b'+' => out.push(b' '),
                // `%XX`: needs two more bytes.
                b'%' if i + 2 < s.len() => {
                    match std::str::from_utf8(&s[i + 1..i + 3])
                        .ok()
                        .and_then(|h| u8::from_str_radix(h, 16).ok())
                    {
                        Some(b) => {
                            out.push(b);
                            i += 2;
                        }
                        None => out.push(b'%'),
                    }
                }
                b => out.push(b),
            }
            i += 1;
        }
        String::from_utf8_lossy(&out).into_owned()
    }
    input
        .split(|b| *b == b'&')
        .filter(|p| !p.is_empty())
        .map(|pair| match pair.iter().position(|b| *b == b'=') {
            Some(i) => (decode(&pair[..i]), decode(&pair[i + 1..])),
            None => (decode(pair), String::new()),
        })
        .collect()
}

/// What a handler gets.
pub struct Ctx {
    pub state: AppState,
    pub user: User,
    pub params: Params,
    pub headers: HeaderMap,
}

impl Ctx {
    /// What this user may do (administrators: everything).
    pub async fn limits(&self) -> crate::users::admin::Limits {
        self.state
            .users
            .limits(&self.user.id)
            .await
            .unwrap_or_else(|e| {
                tracing::error!("limits of {}: {e:#}", self.user.username);
                crate::users::admin::Limits::default()
            })
    }

    /// The bit rate to stream at: the client's wish, within the user's limit (kbit/s, 0 = any).
    pub async fn max_bit_rate(&self) -> i64 {
        let wanted: i64 = self
            .params
            .get("maxBitRate")
            .and_then(|v| v.parse().ok())
            .unwrap_or(0);
        // The account's limit, and the server's for everyone (settings): the lower one.
        let server = self
            .state
            .settings_now
            .get("max_bit_rate")
            .and_then(serde_json::Value::as_i64)
            .filter(|n| *n > 0);
        let account = self.limits().await.max_bit_rate.map(i64::from);
        let cap = match (account, server) {
            (Some(a), Some(s)) => Some(a.min(s)),
            (a, s) => a.or(s),
        };
        match cap {
            Some(cap) if wanted <= 0 || wanted > cap => cap,
            _ => wanted,
        }
    }

    /// Tells the user's devices what changed (see [`crate::events`]).
    pub fn emit(&self, event: crate::events::Event) {
        self.emit_to(&self.user.id, event);
    }

    /// To the devices of another account.
    pub fn emit_to(&self, user_id: &str, event: crate::events::Event) {
        let by = crate::events::device(&self.headers, self.params.get("device"));
        self.state.events.emit(user_id, by.as_deref(), event);
    }
}

pub fn router() -> Router<AppState> {
    Router::new().route("/rest/{endpoint}", any(handle))
}

async fn handle(
    State(state): State<AppState>,
    Path(endpoint): Path<String>,
    peer: Option<Extension<ConnectInfo<SocketAddr>>>,
    headers: HeaderMap,
    RawQuery(query): RawQuery,
    body: Bytes,
) -> Response {
    let params = Params::parse(query.as_deref(), &body);
    let name = endpoint
        .strip_suffix(".view")
        .unwrap_or(&endpoint)
        .to_owned();
    let format = Format::from(&params);

    // Answered without credentials (OpenSubsonic).
    if name == "getOpenSubsonicExtensions" {
        return format.render(system::open_subsonic_extensions());
    }

    let addr = crate::server::client_addr(&headers, peer.map(|p| p.0.0));
    let user = match authenticate(&state, &params, &addr).await {
        Ok(u) => u,
        Err(e) => return format.render(Err(e)),
    };
    let cache_key = AnswerCache::key(&user.id, &name, &params, state.online.is_some());
    // Read before the answer is computed: a write meanwhile makes the stored answer stale.
    let changes = state.db.changes();
    if let Some(key) = &cache_key {
        state.hot.record(key, &user, &name, &params, &format);
        if let Some(cached) = state.answers.get(key, changes) {
            return answer(cached, &headers);
        }
    }
    let ctx = Ctx {
        state,
        user,
        params,
        headers,
    };
    // Binary answers (audio, images); errors still in the Subsonic format.
    let media = match name.as_str() {
        "stream" => Some(media::stream(&ctx, false).await),
        "download" => Some(media::stream(&ctx, true).await),
        "getCoverArt" => Some(media::cover_art(&ctx).await),
        _ => None,
    };
    if let Some(result) = media {
        return result.unwrap_or_else(|e| format.render(Err(e)));
    }
    let reply = dispatch(&ctx, &name).await;
    // A write (a like, a play, a playlist edit): the most asked answers are made again.
    if cache_key.is_none() && ctx.state.db.changes() != changes {
        ctx.state.hot.schedule(&ctx.state);
    }
    match cache_key {
        Some(key) if reply.is_ok() => {
            let rendered = keep(&ctx.state, key, changes, &format, reply);
            // Compressed on the fly (fast level) by the server's compression layer meanwhile.
            answer(rendered, &ctx.headers)
        }
        _ => format.render(reply),
    }
}

/// The most asked cacheable requests, made again in the background after a write (a like, a
/// play): the next screen a client opens finds its answer ready.
#[derive(Default)]
pub struct Hot {
    recipes: std::sync::Mutex<std::collections::HashMap<String, Recipe>>,
    pending: std::sync::atomic::AtomicBool,
    /// When the last write was seen.
    last_write: std::sync::Mutex<Option<std::time::Instant>>,
}

struct Recipe {
    user: User,
    name: String,
    params: Params,
    format: Format,
    hits: u64,
    last: std::time::Instant,
}

/// Requests remembered, and made again after a write.
const HOT_KEPT: usize = 64;
const HOT_REMADE: usize = 16;
/// Made again once writes have stopped for this long (a burst of likes, a scan: one remake).
const HOT_DELAY: std::time::Duration = std::time::Duration::from_millis(150);
/// Gzip versions being made at most; more answers are sent compressed on the fly.
const GZIP_WAITING: usize = 4;

impl Hot {
    fn record(&self, key: &str, user: &User, name: &str, params: &Params, format: &Format) {
        let Ok(mut recipes) = self.recipes.lock() else {
            return;
        };
        if let Some(r) = recipes.get_mut(key) {
            r.hits += 1;
            r.last = std::time::Instant::now();
            return;
        }
        if recipes.len() >= HOT_KEPT
            && let Some(coldest) = recipes
                .iter()
                .min_by_key(|(_, r)| (r.hits, r.last))
                .map(|(k, _)| k.clone())
        {
            recipes.remove(&coldest);
        }
        recipes.insert(
            key.to_owned(),
            Recipe {
                user: user.clone(),
                name: name.to_owned(),
                params: params.clone(),
                format: format.clone(),
                hits: 1,
                last: std::time::Instant::now(),
            },
        );
    }

    fn schedule(&self, state: &AppState) {
        if let Ok(mut last) = self.last_write.lock() {
            *last = Some(std::time::Instant::now());
        }
        if self.pending.swap(true, std::sync::atomic::Ordering::AcqRel) {
            return;
        }
        let state = state.clone();
        tokio::spawn(async move {
            // Until `HOT_DELAY` after the last write.
            loop {
                let last = state
                    .hot
                    .last_write
                    .lock()
                    .ok()
                    .and_then(|l| *l)
                    .unwrap_or_else(std::time::Instant::now);
                let Some(wait) =
                    (last + HOT_DELAY).checked_duration_since(std::time::Instant::now())
                else {
                    break;
                };
                tokio::time::sleep(wait).await;
            }
            let seen = state.db.changes();
            state
                .hot
                .pending
                .store(false, std::sync::atomic::Ordering::Release);
            let mut picked: Vec<_> = match state.hot.recipes.lock() {
                Ok(r) => r.iter().map(|(k, r)| (k.clone(), r.hits, r.last)).collect(),
                Err(_) => return,
            };
            picked.sort_by_key(|(_, hits, last)| std::cmp::Reverse((*hits, *last)));
            for (key, _, _) in picked.into_iter().take(HOT_REMADE) {
                let changes = state.db.changes();
                if changes != seen {
                    // Another write: its own remake follows.
                    break;
                }
                if state.answers.get(&key, changes).is_some() {
                    continue;
                }
                let Some((user, name, params, format)) =
                    state.hot.recipes.lock().ok().and_then(|r| {
                        r.get(&key).map(|r| {
                            (
                                r.user.clone(),
                                r.name.clone(),
                                r.params.clone(),
                                r.format.clone(),
                            )
                        })
                    })
                else {
                    continue;
                };
                let ctx = Ctx {
                    state: state.clone(),
                    user,
                    params,
                    headers: HeaderMap::new(),
                };
                let reply = dispatch(&ctx, &name).await;
                if reply.is_ok() {
                    keep(&state, key, changes, &format, reply);
                }
            }
        });
    }
}

/// Keeps a rendered answer, and makes its gzip version in the background.
fn keep(state: &AppState, key: String, changes: u64, format: &Format, reply: Reply) -> Answer {
    let (content_type, body) = format.text(reply);
    let rendered = Answer::new(content_type, Bytes::from(body));
    state.answers.put(key.clone(), changes, rendered.clone());
    use std::sync::atomic::{AtomicUsize, Ordering};
    static WAITING: AtomicUsize = AtomicUsize::new(0);
    if rendered.body.len() >= 1024 && WAITING.fetch_add(1, Ordering::AcqRel) < GZIP_WAITING {
        let (answers, kept) = (state.answers.clone(), rendered.clone());
        tokio::task::spawn_blocking(move || {
            // Not for an answer a write has already replaced.
            if answers
                .get(&key, changes)
                .is_some_and(|a| a.body == kept.body)
                && let Some(gz) = kept.compressed()
            {
                answers.add_gzip(&key, changes, &kept.body, gz);
            }
            WAITING.fetch_sub(1, Ordering::AcqRel);
        });
    } else if rendered.body.len() >= 1024 {
        WAITING.fetch_sub(1, Ordering::AcqRel);
    }
    rendered
}

/// The answer of a Subsonic route (not the binary ones).
async fn dispatch(ctx: &Ctx, name: &str) -> Reply {
    match name {
        "ping" => Ok(Map::new()),
        "getLicense" => system::license(),
        "tokenInfo" => system::token_info(ctx),
        "getUser" => system::get_user(ctx).await,
        "getUsers" => system::get_users(ctx).await,
        "createUser" => system::create_user(ctx).await,
        "deleteUser" => system::delete_user(ctx).await,
        "changePassword" => system::change_password(ctx).await,
        "getMusicFolders" => system::music_folders(ctx).await,
        "getArtists" => browse::get_artists(ctx).await,
        "getIndexes" => browse::get_indexes(ctx).await,
        "getArtist" => browse::get_artist(ctx).await,
        "getAlbum" => browse::get_album(ctx).await,
        "getSong" => browse::get_song(ctx).await,
        "getMusicDirectory" => browse::get_music_directory(ctx).await,
        "getGenres" => browse::get_genres(ctx).await,
        "getAlbumList2" => browse::album_list(ctx, "albumList2").await,
        "getAlbumList" => browse::album_list(ctx, "albumList").await,
        "getRandomSongs" => browse::random_songs(ctx).await,
        "getSongsByGenre" => browse::songs_by_genre(ctx).await,
        "getStarred2" => browse::starred(ctx, "starred2").await,
        "getStarred" => browse::starred(ctx, "starred").await,
        "getTopSongs" => browse::top_songs(ctx).await,
        "getSimilarSongs2" => browse::similar_songs(ctx, "similarSongs2").await,
        "getSimilarSongs" => browse::similar_songs(ctx, "similarSongs").await,
        "getArtistInfo2" => browse::artist_info(ctx, "artistInfo2").await,
        "getArtistInfo" => browse::artist_info(ctx, "artistInfo").await,
        "getAlbumInfo2" => browse::album_info(ctx, "albumInfo").await,
        "getAlbumInfo" => browse::album_info(ctx, "albumInfo").await,
        "getScanStatus" => browse::scan_status(ctx).await,
        "startScan" => browse::start_scan(ctx).await,
        "star" => annotations::star(ctx, true).await,
        "unstar" => annotations::star(ctx, false).await,
        "setRating" => annotations::set_rating(ctx).await,
        "scrobble" => annotations::scrobble(ctx).await,
        "getNowPlaying" => annotations::get_now_playing(ctx).await,
        "savePlayQueue" => queue::save(ctx, false).await,
        "savePlayQueueByIndex" => queue::save(ctx, true).await,
        "getPlayQueue" => queue::get(ctx, false).await,
        "getPlayQueueByIndex" => queue::get(ctx, true).await,
        "search3" => search::search(ctx, "searchResult3").await,
        "search2" => search::search(ctx, "searchResult2").await,
        "getPlaylists" => playlists::get_playlists(ctx).await,
        "getMusonicLibrary" => musonic::library(ctx).await,
        "getMusonicHome" => musonic::home(ctx).await,
        "getMusonicHomeMore" => musonic::home_more(ctx).await,
        "getMusonicRadio" => radio::radio(ctx).await,
        "getMusonicDiscover" => discover::discover(ctx).await,
        "getMusonicTopSongs" => browse::musonic_top_songs(ctx).await,
        "getMusonicPrepare" => media::musonic_prepare(ctx).await,
        "getMusonicRecent" => recent::get(ctx).await,
        "addMusonicRecent" => recent::add(ctx).await,
        "getMusonicStats" => stats::get(ctx).await,
        "getMusonicRecaps" => stats::recaps(ctx).await,
        "getPlaylist" => playlists::get_playlist(ctx).await,
        "createPlaylist" => playlists::create_playlist(ctx).await,
        "updatePlaylist" => playlists::update_playlist(ctx).await,
        "deletePlaylist" => playlists::delete_playlist(ctx).await,
        "getLyricsBySongId" => media::lyrics_by_song_id(ctx).await,
        "getPodcasts" => podcasts::get_podcasts(ctx).await,
        "getNewestPodcasts" => podcasts::get_newest(ctx).await,
        "getPodcastEpisode" => podcasts::get_episode(ctx).await,
        "createPodcastChannel" => podcasts::create_channel(ctx).await,
        "deletePodcastChannel" => podcasts::delete_channel(ctx).await,
        "refreshPodcasts" => podcasts::refresh(ctx).await,
        "searchPodcasts" => podcasts::search(ctx).await,
        "savePodcastPosition" => podcasts::save_position(ctx).await,
        "getPodcastShow" => podcasts::get_show(ctx).await,
        "getLyrics" => media::lyrics(ctx).await,
        "getInternetRadioStations" => Ok(one(
            "internetRadioStations",
            json!({ "internetRadioStation": [] }),
        )),
        _ => Err(ApiError::new(
            Code::Generic,
            format!("{name} is not implemented yet"),
        )),
    }
}

/// A rendered answer, already compressed when the client accepts gzip.
fn answer(a: Answer, request: &HeaderMap) -> Response {
    let content_type = (
        header::CONTENT_TYPE,
        HeaderValue::from_static(a.content_type),
    );
    let vary = (header::VARY, HeaderValue::from_static("accept-encoding"));
    let etag = (
        header::ETAG,
        HeaderValue::from_str(&a.etag).expect("hex in quotes"),
    );
    // The client keeps it but asks each time (the answer depends on the account).
    let cache = (
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-cache"),
    );
    let known = request
        .get_all(header::IF_NONE_MATCH)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .any(|v| {
            v.split(',')
                .any(|t| t.trim().trim_start_matches("W/") == a.etag.trim_start_matches("W/"))
        });
    if known {
        return (StatusCode::NOT_MODIFIED, [vary, etag, cache]).into_response();
    }
    let accepts_gzip = request
        .get_all(header::ACCEPT_ENCODING)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .any(|v| v.split(',').any(|e| e.trim().starts_with("gzip")));
    match a.gzip {
        Some(gz) if accepts_gzip => (
            [
                content_type,
                vary,
                etag,
                cache,
                (header::CONTENT_ENCODING, HeaderValue::from_static("gzip")),
            ],
            gz,
        )
            .into_response(),
        _ => ([content_type, vary, etag, cache], a.body).into_response(),
    }
}

async fn authenticate(state: &AppState, p: &Params, addr: &str) -> Result<User, ApiError> {
    let users = &state.users;
    if let Some(key) = p.get("apiKey") {
        if ["u", "p", "t", "s"].iter().any(|k| p.has(k)) {
            return Err(ApiError::new(
                Code::ConflictingAuth,
                "Multiple conflicting authentication mechanisms provided",
            ));
        }
        return match users.check_api_key(key).await? {
            Ok(u) => {
                state.journal.signed_in(&u.username, p.get("c"), addr);
                Ok(u)
            }
            Err(AuthError::Suspended) => Err(suspended()),
            Err(_) => {
                state.journal.refused("login.fail", "", p.get("c"), addr);
                Err(ApiError::new(Code::InvalidApiKey, "Invalid API key"))
            }
        };
    }
    let username = p.require("u")?;
    if !state.limiter.allowed(addr, username) {
        state
            .journal
            .refused("login.blocked", username, p.get("c"), addr);
        return Err(ApiError::new(
            Code::WrongCredentials,
            "Too many failed attempts, try again later",
        ));
    }
    let result = match (p.get("p"), p.get("t"), p.get("s")) {
        (Some(pass), _, _) => {
            let pass = match pass.strip_prefix("enc:") {
                Some(hex_pass) => hex::decode(hex_pass)
                    .ok()
                    .and_then(|b| String::from_utf8(b).ok())
                    .unwrap_or_default(),
                None => pass.to_owned(),
            };
            users.check_password(username, &pass).await?
        }
        (None, Some(token), Some(salt)) => users.check_token(username, token, salt).await?,
        _ => return Err(ApiError::missing("p or t+s")),
    };
    match result {
        Ok(user) => {
            state.limiter.succeeded(addr, username);
            state.journal.signed_in(&user.username, p.get("c"), addr);
            Ok(user)
        }
        Err(AuthError::TokenAuthUnavailable) => Err(ApiError::new(
            Code::TokenAuthNotSupported,
            "Token authentication is not available on this server: use apiKey",
        )),
        // The right password: not a guess, the limiter does not count it.
        Err(AuthError::Suspended) => {
            state
                .journal
                .refused("login.suspended", username, p.get("c"), addr);
            Err(suspended())
        }
        Err(_) => {
            state
                .journal
                .refused("login.fail", username, p.get("c"), addr);
            let tried = p.get("p").or(p.get("t")).unwrap_or_default();
            state.limiter.failed(addr, username, tried);
            Err(ApiError::new(
                Code::WrongCredentials,
                "Wrong username or password",
            ))
        }
    }
}

/// What a suspended account is told (its own credentials were right).
fn suspended() -> ApiError {
    ApiError::new(
        Code::NotAuthorized,
        "This account is suspended: ask the server's administrator",
    )
}

#[derive(Clone)]
enum Format {
    Xml,
    Json,
    Jsonp(String),
}

impl Format {
    fn from(p: &Params) -> Self {
        match p.get("f") {
            Some("json") => Self::Json,
            Some("jsonp") => match p.get("callback").filter(|c| valid_callback(c)) {
                Some(cb) => Self::Jsonp(cb.to_owned()),
                None => Self::Json,
            },
            _ => Self::Xml,
        }
    }

    fn render(&self, reply: Reply) -> Response {
        let (content_type, text) = self.text(reply);
        (
            [(header::CONTENT_TYPE, HeaderValue::from_static(content_type))],
            text,
        )
            .into_response()
    }

    /// Content type and text of an answer.
    fn text(&self, reply: Reply) -> (&'static str, String) {
        let mut body = Map::new();
        body.insert(
            "status".into(),
            json!(if reply.is_ok() { "ok" } else { "failed" }),
        );
        body.insert("version".into(), json!(API_VERSION));
        body.insert("type".into(), json!("musonic"));
        body.insert("serverVersion".into(), json!(env!("CARGO_PKG_VERSION")));
        body.insert("openSubsonic".into(), json!(true));
        match reply {
            Ok(fields) => body.extend(fields),
            Err(e) => {
                body.insert(
                    "error".into(),
                    json!({ "code": e.code as i32, "message": e.message }),
                );
            }
        }
        match self {
            Self::Xml => ("application/xml; charset=utf-8", xml::render(&body)),
            Self::Json => (
                "application/json; charset=utf-8",
                json!({ "subsonic-response": body }).to_string(),
            ),
            Self::Jsonp(cb) => (
                "application/javascript; charset=utf-8",
                format!("{cb}({});", json!({ "subsonic-response": body })),
            ),
        }
    }
}

fn valid_callback(cb: &str) -> bool {
    !cb.is_empty()
        && cb.len() <= 64
        && cb
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.')
}

/// A Subsonic answer for `user`, asked by the server itself (a Jam's guests search as their host).
pub async fn ask(state: &AppState, user: User, name: &str, params: &[(&str, &str)]) -> Reply {
    dispatch(&asking(state, user, params), name).await
}

/// A picture (`getCoverArt`) for `user`, online catalog included.
pub async fn cover_for(
    state: &AppState,
    user: User,
    id: &str,
    size: &str,
) -> Result<Response, ApiError> {
    media::cover_art(&asking(state, user, &[("id", id), ("size", size)])).await
}

fn asking(state: &AppState, user: User, params: &[(&str, &str)]) -> Ctx {
    Ctx {
        state: state.clone(),
        user,
        params: Params(
            params
                .iter()
                .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
                .collect(),
        ),
        headers: HeaderMap::new(),
    }
}

/// Shared helper: `{"key": value}`.
pub fn one(key: &str, value: Value) -> Map<String, Value> {
    let mut m = Map::new();
    m.insert(key.into(), value);
    m
}

#[cfg(test)]
mod library_tests;
#[cfg(test)]
mod tests;

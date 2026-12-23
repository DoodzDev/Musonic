//! Jam (ADR-035, [`crate::jam`]).
//!
//! | Route | Who | |
//! |---|---|---|
//! | `GET /v1/me/jam` | account | `{jam}`: its Jam going on, or `null` |
//! | `PUT /v1/me/jam` | account | `{canAdd}`: starts one, or changes what guests may do |
//! | `DELETE /v1/me/jam` | account | Ends it |
//! | `GET /v1/me/jam/qr?origin=` | account | `{link, size, path}`: the guests' address on `origin` (the server as the client reaches it) and its QR code, an SVG path in a square of `size` |
//! | `PUT /v1/me/jam/lyrics` | account | `{track, lyrics}`: the lyrics of the song playing, shown to guests |
//! | `GET /jam/{code}` | anyone | The guests' page |
//! | `GET /v1/jam/{code}` | guests | What plays, the queue, what they may do |
//! | `GET /v1/jam/{code}/lyrics?track=`, `/cover?id=&size=` | guests | Lyrics, pictures |
//! | `GET /v1/jam/{code}/search?q=` | guests who may add | Songs, as the host would find them |
//! | `POST /v1/jam/{code}/songs` | guests who may add | `{id, guest, name}`: to the host's queue |
//!
//! Errors: `{"error": …}`, `over` (404), `viewOnly` (403), `nothingPlays` and `already` (409),
//! `slow` (429). No route gives audio to a guest: a code signs in nowhere else.

use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post, put},
};
use serde::Deserialize;
use serde_json::{Value, json};

use super::{ApiError, Auth, Reply};
use crate::{
    connect::{Command, Player, now_ms},
    events::Event,
    jam::{Jam, Refused, Who},
    server::AppState,
    users::User,
};

/// Songs to come shown to guests.
const QUEUE_SHOWN: usize = 50;
/// Songs found by a search.
const FOUND: &str = "20";
/// Largest lyrics kept: word by word, a long song is about 60 KB.
const MAX_LYRICS: usize = 512 << 10;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/v1/me/jam", get(mine).put(start).delete(stop))
        .route("/v1/me/jam/qr", get(qr))
        .route("/v1/me/jam/lyrics", put(set_lyrics))
        .route("/v1/jam/{code}", get(news))
        .route("/v1/jam/{code}/lyrics", get(lyrics))
        .route("/v1/jam/{code}/cover", get(cover))
        .route("/v1/jam/{code}/search", get(search))
        .route("/v1/jam/{code}/songs", post(add))
        .route("/jam/{code}", get(page))
        .route("/jam/assets/app.js", get(script))
        .route("/jam/assets/style.css", get(style))
}

impl From<Refused> for ApiError {
    fn from(r: Refused) -> Self {
        let (status, why) = match r {
            Refused::Over => (StatusCode::NOT_FOUND, "over"),
            Refused::ViewOnly => (StatusCode::FORBIDDEN, "viewOnly"),
            Refused::Slow => (StatusCode::TOO_MANY_REQUESTS, "slow"),
        };
        ApiError(status, why.into())
    }
}

fn conflict(why: &str) -> ApiError {
    ApiError(StatusCode::CONFLICT, why.into())
}

// ─── The host ────────────────────────────────────────────────────────────────

fn tell(state: &AppState, user: &str, jam: Option<Jam>) {
    state.events.emit(user, None, Event::Jam { jam });
}

async fn mine(State(state): State<AppState>, auth: Auth) -> Reply {
    Ok(Json(json!({ "jam": state.jams.of(&auth.user.id) })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Start {
    can_add: bool,
}

async fn start(State(state): State<AppState>, auth: Auth, Json(body): Json<Start>) -> Reply {
    let jam = state.jams.start(&auth.user.id, body.can_add);
    tell(&state, &auth.user.id, Some(jam.clone()));
    Ok(Json(json!({ "jam": jam })))
}

async fn stop(State(state): State<AppState>, auth: Auth) -> Reply {
    if state.jams.stop(&auth.user.id) {
        tell(&state, &auth.user.id, None);
    }
    Ok(Json(json!({ "jam": null })))
}

#[derive(Deserialize)]
struct Origin {
    origin: String,
}

async fn qr(State(state): State<AppState>, auth: Auth, Query(q): Query<Origin>) -> Reply {
    let origin = q.origin.trim_end_matches('/');
    if !(origin.starts_with("https://") || origin.starts_with("http://")) || origin.len() > 200 {
        return Err(ApiError::bad("origin: the address of the server"));
    }
    let jam = state.jams.of(&auth.user.id).ok_or(Refused::Over)?;
    let link = format!("{origin}/jam/{}", jam.code);
    let (size, path) = drawn(&link).map_err(ApiError::bad)?;
    Ok(Json(json!({ "link": link, "size": size, "path": path })))
}

/// The QR code of `text`: its side in modules, and one SVG path of its dark ones. The white
/// margin is the client's.
fn drawn(text: &str) -> Result<(usize, String), String> {
    let code = qrcode::QrCode::with_error_correction_level(text, qrcode::EcLevel::M)
        .map_err(|e| e.to_string())?;
    let size = code.width();
    let mut path = String::new();
    for (y, row) in code.to_colors().chunks(size).enumerate() {
        let mut x = 0;
        for run in row.chunk_by(|a, b| a == b) {
            if run[0] == qrcode::Color::Dark {
                path.push_str(&format!("M{x} {y}h{}v1H{x}z", run.len()));
            }
            x += run.len();
        }
    }
    Ok((size, path))
}

#[derive(Deserialize)]
struct Lyrics {
    track: String,
    lyrics: Value,
}

async fn set_lyrics(State(state): State<AppState>, auth: Auth, Json(body): Json<Lyrics>) -> Reply {
    if body.track.len() > 128 || body.lyrics.to_string().len() > MAX_LYRICS {
        return Err(ApiError(StatusCode::PAYLOAD_TOO_LARGE, "too long".into()));
    }
    state
        .jams
        .set_lyrics(&auth.user.id, body.track, body.lyrics);
    Ok(Json(json!({ "ok": true })))
}

// ─── The guests ──────────────────────────────────────────────────────────────

/// The host's account; its Jam is over once it is suspended or deleted.
async fn host(state: &AppState, id: &str) -> Result<User, ApiError> {
    match state.users.get(id).await? {
        Some(user) if !user.suspended => Ok(user),
        _ => {
            state.jams.stop(id);
            Err(Refused::Over.into())
        }
    }
}

/// A song as guests see it: what to read and which picture, nothing to play it with.
fn song(s: &Value) -> Value {
    json!({
        "id": s["id"],
        "title": s["title"],
        "artist": s["artist"],
        "album": s["album"],
        "cover": s["coverArt"],
        "duration": s["duration"],
    })
}

/// What the device sends of its queue: the song playing, then the ones to come.
fn to_come(player: &Player) -> impl Iterator<Item = &Value> {
    player
        .queue
        .as_ref()
        .and_then(|q| q["tracks"].as_array())
        .into_iter()
        .flatten()
        .skip(1)
}

async fn news(
    State(state): State<AppState>,
    Path(code): Path<String>,
    Query(who): Query<Who>,
) -> Reply {
    let seen = state.jams.visit(&code, &who).ok_or(Refused::Over)?;
    let host = host(&state, &seen.user).await?;
    let player = state.connect.playing(&seen.user);
    let queue: Vec<Value> = player
        .iter()
        .flat_map(to_come)
        .take(QUEUE_SHOWN)
        .map(|s| {
            let mut out = song(s);
            if let Some(by) = s["id"].as_str().and_then(|id| seen.added.get(id)) {
                out["guest"] = json!(true);
                out["by"] = json!(by);
            }
            out
        })
        .collect();
    Ok(Json(json!({
        "host": host.display_name,
        "canAdd": seen.can_add,
        "now": now_ms(),
        "playing": player.as_ref().map(|p| json!({
            "id": p.track,
            "title": p.title,
            "artist": p.artist,
            "album": p.album,
            "cover": p.cover_art,
            "duration": p.duration,
            "playing": p.playing,
            "position": p.position,
            "positionAt": p.position_at,
        })),
        "queue": queue,
        // Whether the lyrics of the song playing are there: a device looks for them first.
        "lyrics": player.as_ref().and_then(|p| p.track.as_ref()).is_some_and(|id| seen.lyrics.contains(id)),
    })))
}

#[derive(Deserialize)]
struct LyricsQuery {
    track: String,
}

async fn lyrics(
    State(state): State<AppState>,
    Path(code): Path<String>,
    Query(q): Query<LyricsQuery>,
) -> Reply {
    let lyrics = state.jams.lyrics(&code, &q.track).ok_or(Refused::Over)?;
    Ok(Json(json!({ "lyrics": lyrics })))
}

#[derive(Deserialize)]
struct CoverQuery {
    id: String,
    size: Option<u32>,
}

async fn cover(
    State(state): State<AppState>,
    Path(code): Path<String>,
    Query(q): Query<CoverQuery>,
) -> Result<Response, ApiError> {
    let seen = state
        .jams
        .visit(&code, &Who::default())
        .ok_or(Refused::Over)?;
    let host = host(&state, &seen.user).await?;
    let size = q.size.unwrap_or(300).clamp(50, 600).to_string();
    crate::subsonic::cover_for(&state, host, &q.id, &size)
        .await
        .map_err(|_| ApiError(StatusCode::NOT_FOUND, "no picture".into()))
}

#[derive(Deserialize)]
struct SearchQuery {
    q: String,
}

async fn search(
    State(state): State<AppState>,
    Path(code): Path<String>,
    Query(q): Query<SearchQuery>,
) -> Reply {
    let query: String = q.q.trim().chars().take(100).collect();
    // An empty search would list the whole library.
    if query.chars().filter(|c| c.is_alphanumeric()).count() < 2 {
        return Ok(Json(json!({ "songs": [] })));
    }
    let host = host(&state, &state.jams.search(&code)?).await?;
    let found = crate::subsonic::ask(
        &state,
        host,
        "search3",
        &[
            ("query", &query),
            ("songCount", FOUND),
            ("artistCount", "0"),
            ("albumCount", "0"),
        ],
    )
    .await
    .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "search failed".into()))?;
    let songs: Vec<Value> = found["searchResult3"]["song"]
        .as_array()
        .into_iter()
        .flatten()
        .map(song)
        .collect();
    Ok(Json(json!({ "songs": songs })))
}

#[derive(Deserialize)]
struct Add {
    id: String,
    #[serde(flatten)]
    who: Who,
}

async fn add(
    State(state): State<AppState>,
    Path(code): Path<String>,
    Json(body): Json<Add>,
) -> Reply {
    let seen = state.jams.visit(&code, &body.who).ok_or(Refused::Over)?;
    if !seen.can_add {
        return Err(Refused::ViewOnly.into());
    }
    let host = host(&state, &seen.user).await?;
    let user = host.id.clone();
    let player = state
        .connect
        .playing(&user)
        .ok_or_else(|| conflict("nothingPlays"))?;
    // The song playing may be asked again, one waiting may not.
    if to_come(&player).any(|s| s["id"] == body.id.as_str()) {
        return Err(conflict("already"));
    }
    let song = crate::subsonic::ask(&state, host, "getSong", &[("id", &body.id)])
        .await
        .ok()
        .and_then(|mut m| m.remove("song"))
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "no such song".into()))?;
    let (_, by) = state.jams.add(&code, &body.who, &body.id)?;
    let command = Command {
        to: player.device,
        user: None,
        action: "queueAdd".into(),
        params: json!({ "song": song, "by": by }),
        from: "jam".into(),
    };
    state
        .connect
        .command(&state.events, &user, false, "jam", command)
        .map_err(|_| conflict("nothingPlays"))?;
    Ok(Json(json!({ "ok": true })))
}

// ─── The page ────────────────────────────────────────────────────────────────

/// Its own files only, and nothing sent elsewhere.
const PAGE_POLICY: &str = "default-src 'none'; script-src 'self'; style-src 'self'; \
     img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; \
     frame-ancestors 'none'";

fn file(kind: &'static str, body: &'static str, headers: &HeaderMap) -> Response {
    // The page and its files change with the server: checked at each visit, sent again only then.
    let tag = concat!("\"", env!("CARGO_PKG_VERSION"), "\"");
    let same = headers.get(header::IF_NONE_MATCH).is_some_and(|v| v == tag);
    let common = [
        (header::CONTENT_TYPE, kind),
        (header::CONTENT_SECURITY_POLICY, PAGE_POLICY),
        (header::CACHE_CONTROL, "no-cache"),
        (header::ETAG, tag),
    ];
    if same {
        return (StatusCode::NOT_MODIFIED, common).into_response();
    }
    (common, body).into_response()
}

async fn page(headers: HeaderMap) -> Response {
    file(
        "text/html; charset=utf-8",
        include_str!("../jam/page.html"),
        &headers,
    )
}

async fn script(headers: HeaderMap) -> Response {
    file(
        "text/javascript; charset=utf-8",
        include_str!("../jam/app.js"),
        &headers,
    )
}

async fn style(headers: HeaderMap) -> Response {
    file(
        "text/css; charset=utf-8",
        include_str!("../jam/style.css"),
        &headers,
    )
}

#[cfg(test)]
mod tests {
    /// Every dark module is drawn once, on its row: the finder pattern of the top left corner.
    #[test]
    fn a_qr_code_is_one_path() {
        let (size, path) = super::drawn("https://music.example.org/jam/0123456789abcdef").unwrap();
        assert!(size >= 21 && (size - 21).is_multiple_of(4), "{size}");
        assert!(path.starts_with("M0 0h7v1H0z"), "{path}");
        assert!(path.contains("M0 1h1v1H0zM6 1h1v1H6z"));
        assert!(path.contains(&format!("M{} 0h7v1H{}z", size - 7, size - 7)));
    }
}

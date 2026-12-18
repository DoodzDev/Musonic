//! "Recently played" of an account (issue #18): what was launched lately (an album, a
//! playlist, liked songs, the whole library, a Magic Mix, an artist or a song alone), newest
//! first, kept by the server so every device and the web player show the same list.
//!
//! | Route | Answer |
//! |---|---|
//! | `getMusonicRecent?count=` | `musonicRecent`: `play`, up to `count` (default and most [`KEPT`]) launches, each `kind`, `id`, `name`, `artist`, `coverArt`, `playedAt` (milliseconds) |
//! | `addMusonicRecent?kind=&id=&name=&artist=&coverArt=&playedAt=` | empty: the launch goes on top (one entry per `kind` and `id`). `playedAt` lets a device send a launch made offline; a later one already kept wins. An empty `name` keeps the one known |

use rusqlite::params;
use serde_json::{Map, Value, json};

use super::{ApiError, Code, Ctx, Reply, one};

/// Launches kept per account; older ones are dropped.
pub const KEPT: usize = 50;
const KINDS: [&str; 7] = [
    "album", "playlist", "liked", "library", "mix", "artist", "song",
];
/// Longest name or id kept (characters).
const LONGEST: usize = 300;

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

fn clip(value: &str) -> String {
    value.trim().chars().take(LONGEST).collect()
}

fn optional(ctx: &Ctx, name: &str) -> Option<String> {
    ctx.params.get(name).map(clip).filter(|v| !v.is_empty())
}

pub async fn get(ctx: &Ctx) -> Reply {
    let count = ctx
        .params
        .get("count")
        .and_then(|c| c.parse::<usize>().ok())
        .unwrap_or(KEPT)
        .clamp(1, KEPT);
    let user = ctx.user.id.clone();
    let plays = ctx
        .state
        .db
        .call(move |c| {
            let mut st = c.prepare_cached(
                "SELECT kind, item_id, name, artist, cover_art, played_at FROM recent_play
                 WHERE user_id = ?1 ORDER BY played_at DESC, rowid DESC LIMIT ?2",
            )?;
            let rows = st.query_map(params![user, count as i64], |r| {
                let mut m = Map::new();
                m.insert("kind".into(), json!(r.get::<_, String>(0)?));
                m.insert("id".into(), json!(r.get::<_, String>(1)?));
                m.insert("name".into(), json!(r.get::<_, String>(2)?));
                if let Some(a) = r.get::<_, Option<String>>(3)? {
                    m.insert("artist".into(), json!(a));
                }
                if let Some(c) = r.get::<_, Option<String>>(4)? {
                    m.insert("coverArt".into(), json!(c));
                }
                m.insert("playedAt".into(), json!(r.get::<_, i64>(5)?));
                Ok(Value::Object(m))
            })?;
            Ok(rows.collect::<Result<Vec<_>, _>>()?)
        })
        .await?;
    Ok(one("musonicRecent", json!({ "play": plays })))
}

pub async fn add(ctx: &Ctx) -> Reply {
    let kind = ctx.params.require("kind")?.to_owned();
    if !KINDS.contains(&kind.as_str()) {
        return Err(ApiError::new(
            Code::Generic,
            format!("kind: one of {}", KINDS.join(", ")),
        ));
    }
    let id = clip(ctx.params.require("id")?);
    if id.is_empty() {
        return Err(ApiError::new(Code::MissingParameter, "id"));
    }
    let name = optional(ctx, "name").unwrap_or_default();
    let artist = optional(ctx, "artist");
    let cover = optional(ctx, "coverArt");
    let now = now_ms();
    // A launch from the future (a clock ahead) counts as now.
    let played_at = ctx
        .params
        .get("playedAt")
        .and_then(|p| p.parse::<i64>().ok())
        .filter(|p| *p > 0)
        .map_or(now, |p| p.min(now));
    let user = ctx.user.id.clone();
    ctx.state
        .db
        .call(move |c| {
            let tx = c.transaction()?;
            tx.execute(
                "INSERT INTO recent_play(user_id, kind, item_id, name, artist, cover_art, played_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT(user_id, kind, item_id) DO UPDATE SET
                   name = CASE WHEN excluded.name = '' THEN name ELSE excluded.name END,
                   artist = coalesce(excluded.artist, artist),
                   cover_art = coalesce(excluded.cover_art, cover_art),
                   played_at = max(played_at, excluded.played_at)",
                params![user, kind, id, name, artist, cover, played_at],
            )?;
            tx.execute(
                "DELETE FROM recent_play WHERE user_id = ?1 AND rowid NOT IN (
                   SELECT rowid FROM recent_play WHERE user_id = ?1
                   ORDER BY played_at DESC, rowid DESC LIMIT ?2)",
                params![user, KEPT as i64],
            )?;
            tx.commit()?;
            Ok(())
        })
        .await?;
    Ok(Map::new())
}

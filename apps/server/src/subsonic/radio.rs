//! `getMusonicRadio?id=…&count=…&exclude=…`: a radio started from a song, an artist or an album,
//! library or online (`dz-…`). Each call answers a new pick, so a client asks again when its
//! queue runs low, passing what it already has in `exclude` (ids, repeatable or comma-separated).
//!
//! The pick mixes the library (same artists and genres, `getSimilarSongs2`) and, when the online
//! catalog is on for this user, Deezer's radio of the seed's artist (that artist and artists like
//! them). The same song is never offered twice, under one id or another, and the same artist is
//! kept apart when possible.

use std::{
    collections::{HashMap, HashSet, VecDeque},
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};

use serde_json::{Value, json};

use super::{ApiError, Ctx, Reply, musonic::route, one, online};
use crate::{matcher::normalize, online::OnlineId};

/// Songs per answer by default, and at most.
const DEFAULT_COUNT: usize = 50;
const MAX_COUNT: usize = 100;
/// Ids read from `exclude`, at most (a long queue).
const MAX_EXCLUDED: usize = 1000;
/// How far ahead a song by another artist is looked for, to keep the same artist apart.
const SPREAD_LOOKAHEAD: usize = 6;
/// An account asks the online radio at most once in this time: the online catalog's rate limit is
/// shared by every account, and a client refills every few dozen songs (AUD-020 S20). Tests ask
/// several radios in a row.
const ONLINE_EVERY: Duration = if cfg!(test) {
    Duration::ZERO
} else {
    Duration::from_secs(3)
};

/// When each account last asked the online radio.
static LAST_ONLINE: LazyLock<Mutex<HashMap<String, Instant>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Whether this account may ask the online radio now (and notes that it does).
fn online_allowed(user: &str) -> bool {
    match LAST_ONLINE.lock() {
        Ok(mut last) => allowed(&mut last, user, Instant::now(), ONLINE_EVERY),
        Err(_) => true,
    }
}

fn allowed(last: &mut HashMap<String, Instant>, user: &str, now: Instant, every: Duration) -> bool {
    if last
        .get(user)
        .is_some_and(|t| now.duration_since(*t) < every)
    {
        return false;
    }
    if last.len() > 1000 {
        last.retain(|_, t| now.duration_since(*t) < every);
    }
    last.insert(user.to_owned(), now);
    true
}

/// What the radio starts from.
#[derive(Debug, Default)]
struct Seed {
    /// Library id given to `getSimilarSongs2` (the seed, or the library artist of an online seed).
    library: Option<String>,
    /// Online artist whose radio is mixed in.
    online_artist: Option<u64>,
    /// `title|artist` of a seed song, so its other copies are left out.
    song_key: Option<String>,
}

pub async fn radio(ctx: &Ctx) -> Reply {
    let id = ctx.params.require("id")?.to_owned();
    let count = ctx
        .params
        .get("count")
        .and_then(|c| c.parse::<usize>().ok())
        .unwrap_or(DEFAULT_COUNT)
        .clamp(1, MAX_COUNT);
    let mut exclude: HashSet<String> = ctx
        .params
        .all("exclude")
        .into_iter()
        .flat_map(|v| v.split(','))
        .filter(|v| !v.is_empty())
        .take(MAX_EXCLUDED)
        .map(str::to_owned)
        .collect();
    exclude.insert(id.clone());

    let seed = seed(ctx, &id).await?;
    let wanted = count.to_string();
    let (library, online) = tokio::join!(
        async {
            match &seed.library {
                Some(lib) => list(
                    &route(
                        ctx,
                        "getSimilarSongs2",
                        &[("id", lib.as_str()), ("count", wanted.as_str())],
                    )
                    .await,
                ),
                None => Vec::new(),
            }
        },
        async {
            match seed.online_artist {
                // Deezer answers at most 50 per call; a bigger pick than that is rarely asked.
                // Asked again too soon: the library alone answers this time.
                Some(n) if online_allowed(&ctx.user.id) => {
                    online::radio_songs(ctx, n, count.min(50) as i64).await
                }
                _ => Vec::new(),
            }
        },
    );
    let songs = mix(library, online, &exclude, seed.song_key.as_deref(), count);
    Ok(one("musonicRadio", json!({ "song": songs })))
}

fn list(answer: &serde_json::Map<String, Value>) -> Vec<Value> {
    if answer.is_empty() {
        tracing::warn!("radio: no similar songs from the library (see the error above)");
    }
    answer
        .get("similarSongs2")
        .and_then(|v| v.get("song"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
}

async fn seed(ctx: &Ctx, id: &str) -> Result<Seed, ApiError> {
    if let Some(item) = OnlineId::parse(id) {
        let (artist, name, title) = online::radio_artist(ctx, item)
            .await
            .ok_or_else(|| ApiError::not_found("Radio seed"))?;
        let song_key = title.map(|t| key(&t, &name));
        let norm = normalize(&name);
        let library = ctx
            .state
            .db
            .call(move |c| {
                use rusqlite::OptionalExtension;
                Ok(c.query_row(
                    "SELECT id FROM artist WHERE norm_name = ?1 LIMIT 1",
                    [&norm],
                    |r| r.get::<_, String>(0),
                )
                .optional()?)
            })
            .await?;
        return Ok(Seed {
            library,
            online_artist: Some(artist),
            song_key,
        });
    }

    // A library song, artist or album: its (first) artist, and the song's title.
    let wanted = id.to_owned();
    let found = ctx
        .state
        .db
        .call(move |c| {
            use rusqlite::OptionalExtension;
            Ok(c.query_row(
                "SELECT ar.id, ar.name, NULL FROM artist ar WHERE ar.id = ?1
                 UNION ALL
                 SELECT * FROM (SELECT ar.id, ar.name, t.title FROM track t
                     JOIN track_artist ta ON ta.track_id = t.id AND ta.role = 'artist'
                     JOIN artist ar ON ar.id = ta.artist_id
                     WHERE t.id = ?1 ORDER BY ta.position LIMIT 1)
                 UNION ALL
                 SELECT * FROM (SELECT ar.id, ar.name, NULL FROM album_artist aa
                     JOIN artist ar ON ar.id = aa.artist_id
                     WHERE aa.album_id = ?1 ORDER BY aa.position LIMIT 1)
                 LIMIT 1",
                [&wanted],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, Option<String>>(2)?,
                    ))
                },
            )
            .optional()?)
        })
        .await?;
    let Some((artist_id, name, title)) = found else {
        return Err(ApiError::not_found("Radio seed"));
    };
    let online_artist = match online::source_of(ctx, "artist", &artist_id).await? {
        Some(n) => Some(n),
        None => online::find_artist(ctx, &name).await,
    };
    Ok(Seed {
        library: Some(id.to_owned()),
        online_artist,
        song_key: title.map(|t| key(&t, &name)),
    })
}

/// `title|main artist`, normalized: the same song under any id.
fn key(title: &str, artist: &str) -> String {
    let artist = artist.to_lowercase();
    let mut main = artist.split([',', '&']).next().unwrap_or_default();
    for mark in [" feat.", " feat ", " ft.", " ft ", " featuring "] {
        main = main.split(mark).next().unwrap_or_default();
    }
    format!("{}|{}", normalize(title), normalize(main))
}

fn song_key(song: &Value) -> String {
    key(
        song["title"].as_str().unwrap_or_default(),
        song["artist"].as_str().unwrap_or_default(),
    )
}

fn artist_of(song: &Value) -> String {
    normalize(song["artist"].as_str().unwrap_or_default())
}

/// Library and online songs taken in turn, without excluded ids, the seed song or the same song
/// twice (the library copy wins: it has a file); then the same artist kept apart where another
/// one is near.
fn mix(
    library: Vec<Value>,
    online: Vec<Value>,
    exclude: &HashSet<String>,
    seed_key: Option<&str>,
    count: usize,
) -> Vec<Value> {
    let mut seen: HashSet<String> = seed_key.map(str::to_owned).into_iter().collect();
    let mut keep = |song: &Value| {
        let id = song["id"].as_str().unwrap_or_default();
        !id.is_empty() && !exclude.contains(id) && seen.insert(song_key(song))
    };
    let mut library = library
        .into_iter()
        .filter(&mut keep)
        .collect::<VecDeque<_>>();
    let mut online = online
        .into_iter()
        .filter(&mut keep)
        .collect::<VecDeque<_>>();
    let mut taken = Vec::with_capacity(count);
    while taken.len() < count && !(library.is_empty() && online.is_empty()) {
        if let Some(s) = online.pop_front() {
            taken.push(s);
        }
        if taken.len() < count
            && let Some(s) = library.pop_front()
        {
            taken.push(s);
        }
    }
    spread(taken)
}

/// Moves a song by another artist forward when two in a row share their artist.
fn spread(songs: Vec<Value>) -> Vec<Value> {
    let mut rest: VecDeque<Value> = songs.into();
    let mut out: Vec<Value> = Vec::with_capacity(rest.len());
    while let Some(first) = rest.pop_front() {
        let previous = out.last().map(artist_of);
        if previous.as_deref() == Some(artist_of(&first).as_str())
            && let Some(i) = rest
                .iter()
                .take(SPREAD_LOOKAHEAD)
                .position(|s| Some(artist_of(s)) != previous)
        {
            let other = rest.remove(i).expect("index found above");
            rest.push_front(first);
            out.push(other);
            continue;
        }
        out.push(first);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(id: &str, title: &str, artist: &str) -> Value {
        json!({ "id": id, "title": title, "artist": artist })
    }

    fn ids(songs: &[Value]) -> Vec<&str> {
        songs.iter().map(|s| s["id"].as_str().unwrap()).collect()
    }

    #[test]
    fn mixes_in_turn_without_excluded_or_twice_the_same_song() {
        let library = vec![
            song("l1", "One", "A"),
            song("l2", "Two", "B"),
            song("l3", "Seed", "S"),
        ];
        let online = vec![
            song("dz-track-1", "One", "A"), // the library's l1, online
            song("dz-track-2", "Three", "C"),
            song("dz-track-3", "Four", "D"),
        ];
        let exclude: HashSet<String> = ["l2".to_owned()].into();
        let out = mix(library, online, &exclude, Some(&key("Seed", "S")), 10);
        // The library copy of "One" wins: it has a file.
        assert_eq!(ids(&out), ["dz-track-2", "l1", "dz-track-3"]);
    }

    #[test]
    fn stops_at_count() {
        let library = (0..10)
            .map(|i| song(&format!("l{i}"), &format!("L{i}"), &format!("a{i}")))
            .collect();
        let online = (0..10)
            .map(|i| song(&format!("o{i}"), &format!("O{i}"), &format!("b{i}")))
            .collect();
        assert_eq!(mix(library, online, &HashSet::new(), None, 5).len(), 5);
    }

    #[test]
    fn an_account_asks_the_online_radio_once_in_a_while() {
        let mut last = HashMap::new();
        let every = Duration::from_secs(3);
        let t0 = Instant::now();
        assert!(allowed(&mut last, "a", t0, every));
        assert!(!allowed(&mut last, "a", t0 + Duration::from_secs(1), every));
        assert!(
            allowed(&mut last, "b", t0 + Duration::from_secs(1), every),
            "per account"
        );
        assert!(allowed(&mut last, "a", t0 + Duration::from_secs(4), every));
    }

    #[test]
    fn keeps_the_same_artist_apart() {
        let out = spread(vec![
            song("1", "a", "X"),
            song("2", "b", "X"),
            song("3", "c", "Y"),
            song("4", "d", "X"),
        ]);
        assert_eq!(ids(&out), ["1", "3", "2", "4"]);
    }

    #[test]
    fn same_song_key_ignores_case_accents_and_featuring() {
        assert_eq!(key("Été", "Zaz feat. X"), key("ete", "ZAZ"));
        assert_eq!(key("Song", "A & B"), key("song", "a"));
        assert_eq!(key("Song", "A ft. B"), key("song", "a"));
        assert_ne!(key("Song", "Bob Feather"), key("song", "Bob"));
    }
}

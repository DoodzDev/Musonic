//! `getMusonicRadio?id=…&count=…&exclude=…`: a radio started from a song, an artist or an album,
//! library or online (`dz-…`). Each call answers a new pick, so a client asks again when its
//! queue runs low, passing what it already has in `exclude` (ids, repeatable or comma-separated).
//!
//! The pick is drawn from songs close to the seed's artist, each weighed by how close it is:
//! the online radio of the artist (Deezer's order), the radios of a few artists like them, and
//! the library's songs of the artist and of artists like them (liked ones a bit ahead). Library
//! and new songs come in whatever proportion closeness gives, never a fixed share; the draw is
//! weighted at random, so every refill differs. Without the online catalog, the library's similar
//! songs (`getSimilarSongs2`) answer alone, as before. The same song is never offered twice, under
//! one id or another, one artist does not take the whole radio, and the same artist is kept apart
//! when possible.

use std::{
    collections::{HashMap, HashSet, VecDeque},
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};

use serde_json::{Value, json};

use super::{ApiError, Ctx, Reply, model, musonic::route, one, online};
use crate::{matcher::normalize, online::OnlineId};

/// Songs per answer by default, and at most.
const DEFAULT_COUNT: usize = 50;
const MAX_COUNT: usize = 100;
/// Ids read from `exclude`, at most (a long queue).
const MAX_EXCLUDED: usize = 1000;
/// How far ahead a song by another artist is looked for, to keep the same artist apart.
const SPREAD_LOOKAHEAD: usize = 6;
/// Radios of artists like the seed's one mixed in, on each call.
const AROUND: usize = 3;
/// Library songs read per artist like the seed's one (liked ones first), and in all.
const LIBRARY_PER_ARTIST: usize = 4;
const LIBRARY_MAX: i64 = 400;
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
    /// The seed's artist, normalized.
    artist: String,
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
    // Deezer answers at most 50 per call. Asked again too soon: the library alone answers.
    let pool = match seed.online_artist {
        Some(n) if online_allowed(&ctx.user.id) => {
            online::radio_pool(ctx, n, count.min(50) as i64, AROUND).await
        }
        _ => online::RadioPool::default(),
    };
    let mut artists = vec![seed.artist.clone()];
    artists.extend(pool.related.iter().cloned());
    let library = library_songs(ctx, &artists).await?;
    // The library's similar songs (same artists or genres) only without the online radio: a
    // genre alone is too broad next to it.
    let similar = match &seed.library {
        Some(lib) if pool.radio.is_empty() && pool.around.iter().all(|(_, s)| s.is_empty()) => {
            let wanted = count.to_string();
            list(
                &route(
                    ctx,
                    "getSimilarSongs2",
                    &[("id", lib.as_str()), ("count", wanted.as_str())],
                )
                .await,
            )
        }
        _ => Vec::new(),
    };
    let candidates = weigh(&seed.artist, pool, library, similar);
    let songs = draw(
        candidates,
        &exclude,
        seed.song_key.as_deref(),
        &seed.artist,
        count,
        &mut rand::thread_rng(),
    );
    Ok(one("musonicRadio", json!({ "song": songs })))
}

/// The library's songs (with a file) by these artists (normalized names), at most a few per
/// artist, liked ones first, the rest at random.
async fn library_songs(ctx: &Ctx, artists: &[String]) -> Result<Vec<Value>, ApiError> {
    let names = serde_json::to_string(artists).unwrap_or_else(|_| "[]".into());
    let user = ctx.user.id.clone();
    let rows = ctx
        .state
        .db
        .call(move |c| {
            let filter = format!(
                "{} AND t.id IN (SELECT ta.track_id FROM track_artist ta
                    JOIN artist a2 ON a2.id = ta.artist_id
                    WHERE a2.norm_name IN (SELECT value FROM json_each(?2)))",
                model::HAS_FILE
            );
            Ok(model::songs(
                c,
                &filter,
                "random() LIMIT ?3",
                &[&user, &names, &LIBRARY_MAX],
            )?)
        })
        .await?;
    let mut rows = rows;
    // Liked songs first, so they are the ones kept for each artist.
    rows.sort_by_key(|s| s.get("starred").is_none());
    let mut per: HashMap<String, usize> = HashMap::new();
    Ok(rows
        .into_iter()
        .filter(|s| {
            let n = per.entry(main_artist(s)).or_default();
            *n += 1;
            *n <= LIBRARY_PER_ARTIST
        })
        .collect())
}

/// Every candidate with its closeness to the seed (0 to 1): the artist's online radio from 1 down
/// to 0.5 in Deezer's order; the radios of artists like them a bit less, the closer the artist the
/// more; library songs by the seed's artist or a close one about as much, +0.2 when liked, +0.05
/// when played; the library's similar songs (same genre) little.
fn weigh(
    seed_artist: &str,
    pool: online::RadioPool,
    library: Vec<Value>,
    similar: Vec<Value>,
) -> Vec<(Value, f64)> {
    let rank: HashMap<&str, usize> = pool
        .related
        .iter()
        .enumerate()
        .map(|(i, a)| (a.as_str(), i))
        .collect();
    let mut out = Vec::new();
    let n = pool.radio.len().max(1) as f64;
    for (i, s) in pool.radio.into_iter().enumerate() {
        out.push((s, 1.0 - 0.5 * i as f64 / n));
    }
    for (r, songs) in pool.around {
        let base = (0.7 - 0.04 * r as f64).max(0.3);
        let n = songs.len().max(1) as f64;
        for (i, s) in songs.into_iter().enumerate() {
            out.push((s, base * (1.0 - 0.4 * i as f64 / n)));
        }
    }
    for s in library {
        let artist = main_artist(&s);
        let mut w = if artist == seed_artist {
            0.8
        } else {
            match rank.get(artist.as_str()) {
                Some(&r) => (0.75 - 0.02 * r as f64).max(0.35),
                None => 0.4, // a close artist featured on someone else's song
            }
        };
        if s.get("starred").is_some() {
            w += 0.2;
        }
        if s["playCount"].as_i64().unwrap_or(0) > 0 {
            w += 0.05;
        }
        out.push((s, w.min(1.0)));
    }
    for s in similar {
        out.push((s, 0.08));
    }
    out
}

/// A weighted draw without replacement (the closer, the likelier, and the earlier): no excluded
/// id, no seed song, no song twice (the first copy drawn wins), one artist at most a sixth of the
/// radio (the seed's one a fifth) while others are left; then the same artist kept apart.
fn draw(
    candidates: Vec<(Value, f64)>,
    exclude: &HashSet<String>,
    seed_key: Option<&str>,
    seed_artist: &str,
    count: usize,
    rng: &mut impl rand::Rng,
) -> Vec<Value> {
    // Efraimidis–Spirakis: sort by u^(1/w), the bigger first.
    let mut keyed: Vec<(f64, Value)> = candidates
        .into_iter()
        .filter(|(_, w)| *w > 0.0)
        .map(|(s, w)| (rng.r#gen::<f64>().powf(1.0 / w), s))
        .collect();
    keyed.sort_by(|a, b| b.0.total_cmp(&a.0));

    let cap_seed = (count / 5).max(3);
    let cap_other = (count / 6).max(2);
    let mut seen: HashSet<String> = seed_key.map(str::to_owned).into_iter().collect();
    let mut per: HashMap<String, usize> = HashMap::new();
    let mut taken = Vec::with_capacity(count);
    let mut held = Vec::new();
    for (_, s) in keyed {
        if taken.len() >= count {
            break;
        }
        let id = s["id"].as_str().unwrap_or_default();
        if id.is_empty() || exclude.contains(id) || !seen.insert(song_key(&s)) {
            continue;
        }
        let artist = main_artist(&s);
        let cap = if artist == seed_artist {
            cap_seed
        } else {
            cap_other
        };
        let n = per.entry(artist).or_default();
        if *n >= cap {
            held.push(s);
            continue;
        }
        *n += 1;
        taken.push(s);
    }
    // Too few other songs: the ones held back fill the radio, still in draw order.
    for s in held {
        if taken.len() >= count {
            break;
        }
        taken.push(s);
    }
    spread(taken)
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
        let wanted_norm = norm.clone();
        let library = ctx
            .state
            .db
            .call(move |c| {
                use rusqlite::OptionalExtension;
                Ok(c.query_row(
                    "SELECT id FROM artist WHERE norm_name = ?1 LIMIT 1",
                    [&wanted_norm],
                    |r| r.get::<_, String>(0),
                )
                .optional()?)
            })
            .await?;
        return Ok(Seed {
            library,
            online_artist: Some(artist),
            song_key,
            artist: norm,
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
        artist: normalize(&name),
    })
}

/// `title|main artist`, normalized: the same song under any id.
fn key(title: &str, artist: &str) -> String {
    format!("{}|{}", normalize(title), main(artist))
}

/// The first artist of an artist line ("A, B", "A & B", "A feat. B"), normalized.
fn main(artist: &str) -> String {
    let artist = artist.to_lowercase();
    let mut first = artist.split([',', '&', '•']).next().unwrap_or_default();
    for mark in [" feat.", " feat ", " ft.", " ft ", " featuring "] {
        first = first.split(mark).next().unwrap_or_default();
    }
    normalize(first)
}

fn main_artist(song: &Value) -> String {
    main(song["artist"].as_str().unwrap_or_default())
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

    fn rng() -> rand::rngs::StdRng {
        use rand::SeedableRng;
        rand::rngs::StdRng::seed_from_u64(7)
    }

    fn weighed(songs: &[(&str, &str, &str, f64)]) -> Vec<(Value, f64)> {
        songs
            .iter()
            .map(|(id, t, a, w)| (song(id, t, a), *w))
            .collect()
    }

    #[test]
    fn never_excluded_the_seed_nor_twice_the_same_song() {
        let candidates = weighed(&[
            ("l1", "One", "A", 0.9),
            ("dz-track-1", "One", "A", 0.9), // l1, online
            ("l2", "Two", "B", 0.9),
            ("l3", "Seed", "S", 0.9),
            ("dz-track-2", "Three", "C", 0.9),
        ]);
        let exclude: HashSet<String> = ["l2".to_owned()].into();
        let out = draw(
            candidates,
            &exclude,
            Some(&key("Seed", "S")),
            "s",
            10,
            &mut rng(),
        );
        let got = ids(&out);
        assert_eq!(got.len(), 2, "{got:?}");
        assert!(got.contains(&"dz-track-2"));
        assert!(got.contains(&"l1") ^ got.contains(&"dz-track-1"), "{got:?}");
    }

    #[test]
    fn stops_at_count() {
        let candidates = (0..20)
            .map(|i| {
                (
                    song(&format!("s{i}"), &format!("T{i}"), &format!("a{i}")),
                    0.5,
                )
            })
            .collect();
        assert_eq!(
            draw(candidates, &HashSet::new(), None, "x", 5, &mut rng()).len(),
            5
        );
    }

    #[test]
    fn closer_songs_come_more_often_with_no_fixed_share() {
        // 20 close library songs, 20 far online ones: the close ones win most draws...
        let mut close = 0;
        for seed in 0..50u64 {
            use rand::SeedableRng;
            let mut r = rand::rngs::StdRng::seed_from_u64(seed);
            let mut c: Vec<(Value, f64)> = (0..20)
                .map(|i| {
                    (
                        song(&format!("l{i}"), &format!("L{i}"), &format!("a{i}")),
                        0.9,
                    )
                })
                .collect();
            c.extend((0..20).map(|i| {
                (
                    song(&format!("dz-track-{i}"), &format!("O{i}"), &format!("b{i}")),
                    0.1,
                )
            }));
            let out = draw(c, &HashSet::new(), None, "x", 10, &mut r);
            close += out
                .iter()
                .filter(|s| s["id"].as_str().unwrap().starts_with('l'))
                .count();
        }
        assert!(close > 400, "{close} of 500");
        // ... and the other way round when the online songs are the close ones.
        let c: Vec<(Value, f64)> = (0..20)
            .map(|i| {
                (
                    song(&format!("l{i}"), &format!("L{i}"), &format!("a{i}")),
                    0.1,
                )
            })
            .chain((0..20).map(|i| {
                (
                    song(&format!("dz-track-{i}"), &format!("O{i}"), &format!("b{i}")),
                    0.9,
                )
            }))
            .collect();
        let out = draw(c, &HashSet::new(), None, "x", 10, &mut rng());
        assert!(
            out.iter()
                .filter(|s| s["id"].as_str().unwrap().starts_with("dz-"))
                .count()
                >= 7
        );
    }

    #[test]
    fn one_artist_does_not_take_the_whole_radio_while_others_are_left() {
        let mut c: Vec<(Value, f64)> = (0..20)
            .map(|i| (song(&format!("x{i}"), &format!("X{i}"), "Same"), 1.0))
            .collect();
        c.extend((0..20).map(|i| {
            (
                song(&format!("o{i}"), &format!("O{i}"), &format!("o{i}")),
                0.05,
            )
        }));
        let out = draw(c, &HashSet::new(), None, "seed", 12, &mut rng());
        assert_eq!(out.len(), 12);
        assert!(
            out.iter().filter(|s| s["artist"] == "Same").count() <= 2,
            "{:?}",
            ids(&out)
        );
        // Nothing else left: the held songs fill the radio.
        let c = (0..20)
            .map(|i| (song(&format!("x{i}"), &format!("X{i}"), "Same"), 1.0))
            .collect();
        assert_eq!(
            draw(c, &HashSet::new(), None, "seed", 12, &mut rng()).len(),
            12
        );
    }

    #[test]
    fn library_songs_weigh_by_artist_closeness_and_likes() {
        let pool = online::RadioPool {
            radio: vec![song("dz-track-1", "R", "Seed")],
            related: vec!["near".into(), "far".into()],
            around: vec![],
        };
        let mut liked = song("l2", "B", "Far");
        liked["starred"] = json!("2026-01-01T00:00:00Z");
        let w = weigh(
            "seed",
            pool,
            vec![
                song("l0", "S", "Seed"),
                song("l1", "A", "Near"),
                liked,
                song("l3", "C", "Other"),
            ],
            vec![song("g1", "G", "Genre")],
        );
        let of = |id: &str| w.iter().find(|(s, _)| s["id"] == id).unwrap().1;
        assert_eq!(of("dz-track-1"), 1.0);
        assert!(of("l0") > of("l1") && of("l1") > of("l3"));
        assert!(of("l2") > of("l1"), "liked goes ahead");
        assert!(of("g1") < 0.1);
    }

    #[test]
    fn main_artist_ignores_featuring_and_bullets() {
        assert_eq!(main("Pitbull • Jennifer Lopez"), "pitbull");
        assert_eq!(main("Daft Punk feat. Pharrell"), "daft punk");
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

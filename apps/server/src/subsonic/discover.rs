//! `getMusonicDiscover`: the shelves under the search field, a new pick on every visit.
//!
//! It starts from up to three artists the account listens to or likes, drawn at random among
//! its latest ones, and asks the online catalog for each one's radio (them and artists like
//! them) and the artists like them. What it shows is never these artists nor any artist the
//! account already plays or likes: "For you" and two "In the same style as …" shelves of songs,
//! one song per artist, and "Artists to discover". An artist is shown in one shelf only.
//!
//! Without the online catalog, every shelf is empty.

use std::{
    collections::{HashMap, HashSet},
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};

use rand::seq::SliceRandom;
use serde_json::{Value, json};

use super::{Ctx, Reply, one, online};
use crate::{
    matcher::normalize,
    online::deezer::{DzArtist, DzTrack},
};

/// Latest artists the seeds are drawn from, and how many are drawn.
const CANDIDATES: usize = 10;
const SEEDS: usize = 3;
/// "In the same style as …" shelves, and songs per song shelf.
const SAME_STYLE: usize = 2;
const SHELF_SONGS: usize = 10;
const FOR_YOU_SONGS: usize = 12;
/// Below this, a "same style" shelf is not shown (its songs go to "For you").
const SHELF_MIN: usize = 4;
const ARTISTS: usize = 12;
/// Asked of the online catalog per seed.
const RADIO: i64 = 50;
const RELATED: i64 = 20;
/// Asked again within this time, the account gets the same answer: the online catalog's rate
/// limit is shared by every account (as the radio's, AUD-020 S20).
const KEEP: Duration = if cfg!(test) {
    Duration::ZERO
} else {
    Duration::from_secs(3)
};

static LAST: LazyLock<Mutex<HashMap<String, (Instant, Value)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub async fn discover(ctx: &Ctx) -> Reply {
    let user = ctx.user.id.clone();
    if let Some(answer) = recent_answer(&user) {
        return Ok(one("musonicDiscover", answer));
    }

    let (candidates, known) = listened(ctx).await?;
    let mut seeds = candidates;
    seeds.truncate(CANDIDATES);
    seeds.shuffle(&mut rand::thread_rng());
    seeds.truncate(SEEDS);

    let found = futures_join(ctx, &seeds).await;
    let pick = pick(found, &known, &mut rand::thread_rng());

    let for_you = online::songs_of(ctx, &pick.for_you).await;
    let mut same_style = Vec::new();
    for (artist, tracks) in &pick.same_style {
        same_style.push(json!({ "artist": artist, "song": online::songs_of(ctx, tracks).await }));
    }
    let artists: Vec<Value> = pick.artists.iter().map(online::artist_of).collect();
    let answer = json!({ "forYou": for_you, "sameStyle": same_style, "artist": artists });

    if let Ok(mut last) = LAST.lock() {
        if last.len() > 1000 {
            last.retain(|_, (at, _)| at.elapsed() < KEEP);
        }
        last.insert(user, (Instant::now(), answer.clone()));
    }
    Ok(one("musonicDiscover", answer))
}

fn recent_answer(user: &str) -> Option<Value> {
    let last = LAST.lock().ok()?;
    let (at, answer) = last.get(user)?;
    (at.elapsed() < KEEP).then(|| answer.clone())
}

/// Each seed's radio and like artists, asked together.
async fn futures_join(ctx: &Ctx, seeds: &[String]) -> Vec<(String, Vec<DzTrack>, Vec<DzArtist>)> {
    let asks = seeds
        .iter()
        .map(|name| online::discover_seed(ctx, name, RADIO, RELATED));
    futures_util::future::join_all(asks)
        .await
        .into_iter()
        .flatten()
        .collect()
}

/// The account's latest artists (played, then liked, newest first, each once) and every artist
/// it plays or likes (normalized names).
async fn listened(ctx: &Ctx) -> Result<(Vec<String>, HashSet<String>), super::ApiError> {
    let user = ctx.user.id.clone();
    ctx.state
        .db
        .call(move |c| {
            let latest = |sql: &str| -> rusqlite::Result<Vec<String>> {
                let mut st = c.prepare(sql)?;
                let rows = st.query_map([&user], |r| r.get::<_, String>(0))?;
                rows.collect()
            };
            let played = latest(
                "SELECT ar.name FROM annotation an
                   JOIN track_artist ta ON ta.track_id = an.item_id AND ta.role = 'artist'
                   JOIN artist ar ON ar.id = ta.artist_id
                  WHERE an.user_id = ?1 AND an.item_type = 'track' AND an.last_played_at IS NOT NULL
                  GROUP BY ar.id ORDER BY MAX(an.last_played_at) DESC LIMIT 20",
            )?;
            let liked = latest(
                "SELECT name FROM (
                   SELECT ar.id, ar.name, MAX(an.starred_at) AS at FROM annotation an
                     JOIN track_artist ta ON ta.track_id = an.item_id AND ta.role = 'artist'
                     JOIN artist ar ON ar.id = ta.artist_id
                    WHERE an.user_id = ?1 AND an.item_type = 'track' AND an.starred_at IS NOT NULL
                    GROUP BY ar.id
                   UNION ALL
                   SELECT ar.id, ar.name, an.starred_at FROM annotation an
                     JOIN artist ar ON ar.id = an.item_id
                    WHERE an.user_id = ?1 AND an.item_type = 'artist' AND an.starred_at IS NOT NULL)
                  ORDER BY at DESC LIMIT 20",
            )?;
            let known = latest(
                "SELECT DISTINCT ar.norm_name FROM annotation an
                   JOIN track_artist ta ON ta.track_id = an.item_id
                   JOIN artist ar ON ar.id = ta.artist_id
                  WHERE an.user_id = ?1 AND an.item_type = 'track'
                    AND (an.play_count > 0 OR an.starred_at IS NOT NULL)
                 UNION
                 SELECT ar.norm_name FROM annotation an JOIN artist ar ON ar.id = an.item_id
                  WHERE an.user_id = ?1 AND an.item_type = 'artist' AND an.starred_at IS NOT NULL",
            )?;
            let mut seen = HashSet::new();
            let mut candidates: Vec<String> = played
                .into_iter()
                .chain(liked)
                .filter(|n| seen.insert(normalize(n)))
                .collect();
            // A new account: artists of the library, at random.
            if candidates.is_empty() {
                let mut st = c.prepare("SELECT name FROM artist ORDER BY random() LIMIT ?1")?;
                candidates = st
                    .query_map([CANDIDATES as i64], |r| r.get::<_, String>(0))?
                    .collect::<rusqlite::Result<_>>()?;
            }
            Ok((candidates, known.into_iter().collect()))
        })
        .await
        .map_err(Into::into)
}

#[derive(Debug, Default)]
struct Pick {
    for_you: Vec<DzTrack>,
    same_style: Vec<(String, Vec<DzTrack>)>,
    artists: Vec<DzArtist>,
}

fn artist_key(t: &DzTrack) -> Option<String> {
    t.artist.as_ref().map(|a| normalize(&a.name))
}

/// Up to `max` songs, one per artist not yet used (each becomes used).
fn one_per_artist<'a>(
    tracks: impl IntoIterator<Item = &'a DzTrack>,
    used: &mut HashSet<String>,
    max: usize,
) -> Vec<DzTrack> {
    let mut out = Vec::new();
    for t in tracks {
        if out.len() >= max {
            break;
        }
        let Some(key) = artist_key(t) else { continue };
        if key.is_empty() || !used.insert(key) {
            continue;
        }
        out.push(t.clone());
    }
    out
}

/// The shelves from each seed's radio and like artists. Seeds and known artists are never
/// shown; an artist is shown once across all shelves.
fn pick(
    seeds: Vec<(String, Vec<DzTrack>, Vec<DzArtist>)>,
    known: &HashSet<String>,
    rng: &mut impl rand::Rng,
) -> Pick {
    let mut used: HashSet<String> = known.clone();
    used.extend(seeds.iter().map(|(name, ..)| normalize(name)));
    // The seed as the online catalog spells it (its radio starts with it).
    for (_, tracks, _) in &seeds {
        if let Some(own) = tracks.first().and_then(artist_key) {
            used.insert(own);
        }
    }

    let mut out = Pick::default();
    let mut rest: Vec<DzTrack> = Vec::new();
    for (i, (name, tracks, _)) in seeds.iter().enumerate() {
        if i < SAME_STYLE && out.same_style.len() < SAME_STYLE {
            let mut trial = used.clone();
            let shelf = one_per_artist(tracks, &mut trial, SHELF_SONGS);
            if shelf.len() >= SHELF_MIN {
                used = trial;
                out.same_style.push((name.clone(), shelf));
                continue;
            }
        }
        rest.extend(tracks.iter().cloned());
    }
    // "For you": the other seeds' radios and what the shelves left, mixed.
    for (_, tracks, _) in &seeds {
        rest.extend(tracks.iter().cloned());
    }
    rest.shuffle(rng);
    out.for_you = one_per_artist(&rest, &mut used, FOR_YOU_SONGS);

    // Artists to discover: the seeds' like artists, taken in turn.
    // Shuffled: the online catalog lists them in the same order every time.
    let lists: Vec<Vec<DzArtist>> = seeds
        .iter()
        .map(|(_, _, like)| {
            let mut like = like.clone();
            like.shuffle(rng);
            like
        })
        .collect();
    let longest = lists.iter().map(|l| l.len()).max().unwrap_or(0);
    'outer: for i in 0..longest {
        for list in &lists {
            if out.artists.len() >= ARTISTS {
                break 'outer;
            }
            if let Some(a) = list.get(i) {
                let key = normalize(&a.name);
                if !key.is_empty() && used.insert(key) {
                    out.artists.push(a.clone());
                }
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::SeedableRng;

    fn artist(id: u64, name: &str) -> DzArtist {
        DzArtist {
            id,
            name: name.into(),
            ..Default::default()
        }
    }

    fn track(id: u64, by: &str) -> DzTrack {
        DzTrack {
            id,
            title: format!("song {id}"),
            artist: Some(artist(id * 10, by)),
            ..Default::default()
        }
    }

    fn radio(seed: &str, others: &[&str], per: u64, base: u64) -> Vec<DzTrack> {
        let mut out = vec![track(base, seed)];
        for (i, a) in others.iter().enumerate() {
            for k in 0..per {
                out.push(track(base + 1 + i as u64 * per + k, a));
            }
        }
        out
    }

    fn names(tracks: &[DzTrack]) -> Vec<String> {
        tracks
            .iter()
            .map(|t| t.artist.as_ref().unwrap().name.clone())
            .collect()
    }

    #[test]
    fn never_the_seeds_nor_known_artists_and_each_artist_once() {
        let a: Vec<&str> = vec!["A1", "A2", "A3", "A4", "A5", "Known"];
        let b: Vec<&str> = vec!["B1", "B2", "B3", "B4", "A1"];
        let c: Vec<&str> = vec!["C1", "C2", "B1", "C3"];
        let seeds = vec![
            (
                "Seed A".to_owned(),
                radio("Seed A", &a, 2, 100),
                vec![artist(1, "A1"), artist(2, "R1")],
            ),
            (
                "Seed B".to_owned(),
                radio("Seed B", &b, 2, 200),
                vec![artist(3, "R2"), artist(4, "Known")],
            ),
            (
                "Seed C".to_owned(),
                radio("Seed C", &c, 2, 300),
                vec![artist(5, "R3"), artist(6, "Seed A")],
            ),
        ];
        let known: HashSet<String> = [normalize("Known")].into();
        let pick = pick(seeds, &known, &mut rand::rngs::StdRng::seed_from_u64(7));

        assert_eq!(pick.same_style.len(), 2);
        assert_eq!(pick.same_style[0].0, "Seed A");
        assert_eq!(names(&pick.same_style[0].1), ["A1", "A2", "A3", "A4", "A5"]);
        // A1 was already shown: not again.
        assert_eq!(names(&pick.same_style[1].1), ["B1", "B2", "B3", "B4"]);
        let mut shown: Vec<String> = pick.same_style.iter().flat_map(|(_, t)| names(t)).collect();
        shown.extend(names(&pick.for_you));
        shown.extend(pick.artists.iter().map(|a| a.name.clone()));
        let unique: HashSet<&String> = shown.iter().collect();
        assert_eq!(
            unique.len(),
            shown.len(),
            "an artist shown twice: {shown:?}"
        );
        for never in ["Seed A", "Seed B", "Seed C", "Known"] {
            assert!(!shown.iter().any(|n| n == never), "{never} shown");
        }
        let mut for_you = names(&pick.for_you);
        for_you.sort();
        assert_eq!(for_you, ["C1", "C2", "C3"]);
        // A1 is shown already; the others in any order.
        let mut artists: Vec<&str> = pick.artists.iter().map(|a| a.name.as_str()).collect();
        artists.sort();
        assert_eq!(artists, ["R1", "R2", "R3"]);
    }

    #[test]
    fn a_thin_shelf_goes_to_for_you() {
        let seeds = vec![
            (
                "Seed A".to_owned(),
                radio("Seed A", &["A1", "A2"], 3, 100),
                vec![],
            ),
            (
                "Seed B".to_owned(),
                radio("Seed B", &["B1", "B2", "B3", "B4"], 1, 200),
                vec![],
            ),
        ];
        let pick = pick(
            seeds,
            &HashSet::new(),
            &mut rand::rngs::StdRng::seed_from_u64(1),
        );
        assert_eq!(pick.same_style.len(), 1);
        assert_eq!(pick.same_style[0].0, "Seed B");
        let mut for_you = names(&pick.for_you);
        for_you.sort();
        assert_eq!(for_you, ["A1", "A2"]);
    }
}

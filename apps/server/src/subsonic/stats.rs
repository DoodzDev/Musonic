//! Listening statistics of the account (ADR-038, issue #28), counted in the time zone of the
//! device that asks. Each account sees its own plays only.
//!
//! | Route | Answer |
//! |---|---|
//! | `getMusonicStats?period=&tz=` | `musonicStats`: the plays of `period` (`2026-12`, `2026` or `all`) counted in the zone `tz` (IANA name; UTC when unknown): totals, tops, hours, days or months, decades, discoveries, record day, song on repeat, top artist card (see [`crate::stats`]) |
//! | `getMusonicRecaps?tz=` | `musonicRecaps`: `recap`, the recaps ready (`period`, `kind` `month` or `year`, `plays`, `soFar`), newest first: each finished month of at least 20 plays, each finished year of at least 50, and the current year from 1 December |

use std::collections::HashMap;

use jiff::{Timestamp, tz::TimeZone};
use rusqlite::{Connection, params};
use serde_json::{Value, json};

use super::{ApiError, Code, Ctx, Reply, one};
use crate::stats::{self, Period, Play, aggregate::artist_key};

/// A month offers its recap from this many plays.
const MONTH_RECAP: i64 = 20;
/// A year offers its recap from this many plays (household accounts play little: ADR-038).
const YEAR_RECAP: i64 = 50;

/// Now, in seconds; tests set it with `now=` (milliseconds).
fn now(ctx: &Ctx) -> i64 {
    #[cfg(test)]
    if let Some(ms) = ctx.params.get("now").and_then(|n| n.parse::<i64>().ok()) {
        return ms / 1000;
    }
    let _ = ctx;
    Timestamp::now().as_second()
}

fn split(names: Option<String>) -> Vec<String> {
    names
        .map(|n| {
            n.split('|')
                .filter(|s| !s.is_empty())
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}

/// The plays of `user` in `[from, to)`, from their song when it is still there, otherwise from
/// the copy kept at its deletion.
fn read_plays(c: &Connection, user: &str, from: i64, to: i64) -> rusqlite::Result<Vec<Play>> {
    const RANGE: &str = "s.user_id = ?1 AND s.played_at >= ?2 AND s.played_at < ?3";
    let mut artists: HashMap<String, Vec<(Option<String>, String)>> = HashMap::new();
    let mut st = c.prepare(&format!(
        "SELECT DISTINCT ta.track_id, ta.position, a.id, a.name FROM scrobble s
           JOIN track_artist ta ON ta.track_id = s.track_id AND ta.role = 'artist'
           JOIN artist a ON a.id = ta.artist_id
          WHERE {RANGE} ORDER BY ta.track_id, ta.position, a.name"
    ))?;
    let mut rows = st.query(params![user, from, to])?;
    while let Some(r) = rows.next()? {
        artists
            .entry(r.get(0)?)
            .or_default()
            .push((Some(r.get(2)?), r.get(3)?));
    }
    // A song's own genres, otherwise those of its album.
    let mut genres: HashMap<String, Vec<String>> = HashMap::new();
    let mut st = c.prepare(&format!(
        "SELECT DISTINCT t.id, g.name FROM scrobble s JOIN track t ON t.id = s.track_id
           JOIN genre g ON g.id IN (
             SELECT genre_id FROM track_genre WHERE track_id = t.id
             UNION ALL
             SELECT genre_id FROM album_genre WHERE album_id = t.album_id
               AND NOT EXISTS (SELECT 1 FROM track_genre WHERE track_id = t.id))
          WHERE {RANGE} ORDER BY t.id, g.name"
    ))?;
    let mut rows = st.query(params![user, from, to])?;
    while let Some(r) = rows.next()? {
        genres.entry(r.get(0)?).or_default().push(r.get(1)?);
    }
    let mut st = c.prepare(&format!(
        "SELECT s.played_at, s.track_id, coalesce(t.title, s.title, ''),
                coalesce(t.duration_ms, s.duration_ms, 0), t.album_id, coalesce(al.title, s.album),
                coalesce(al.artist_display, t.artist_display, ''),
                coalesce(nullif(t.year, 0), nullif(al.year, 0),
                         nullif(CAST(substr(al.release_date, 1, 4) AS INTEGER), 0), nullif(s.year, 0)),
                s.artists, s.genres, t.artist_display,
                coalesce(al.cover_ref, al.cover_url, t.cover_url) IS NOT NULL
           FROM scrobble s
           LEFT JOIN track t ON t.id = s.track_id
           LEFT JOIN album al ON al.id = t.album_id
          WHERE {RANGE}"
    ))?;
    let mut rows = st.query(params![user, from, to])?;
    let mut plays = Vec::new();
    while let Some(r) = rows.next()? {
        let track: Option<String> = r.get(1)?;
        let album_id: Option<String> = r.get(4)?;
        let album: Option<String> = r.get(5)?;
        let (mut by, kinds) = match &track {
            Some(id) => (
                artists.get(id).cloned().unwrap_or_default(),
                genres.get(id).cloned().unwrap_or_default(),
            ),
            None => (
                split(r.get(8)?).into_iter().map(|n| (None, n)).collect(),
                split(r.get(9)?),
            ),
        };
        if by.is_empty()
            && let Some(display) = r.get::<_, Option<String>>(10)?.filter(|d| !d.is_empty())
        {
            by.push((None, display));
        }
        let has_cover: Option<bool> = r.get(11)?;
        let album_artist: String = r.get(6)?;
        plays.push(Play {
            at: r.get(0)?,
            title: r.get(2)?,
            duration_ms: r.get(3)?,
            cover: album_id.clone().filter(|_| has_cover == Some(true)),
            album: album.map(|title| (album_id, title)),
            album_artist: if album_artist.is_empty() {
                by.first().map(|(_, n)| n.clone()).unwrap_or_default()
            } else {
                album_artist
            },
            year: r.get(7)?,
            genres: kinds,
            artists: by,
            track,
        });
    }
    Ok(plays)
}

/// The first play ever of each artist of `plays`, by [`artist_key`].
fn first_plays(
    c: &Connection,
    user: &str,
    plays: &[Play],
) -> rusqlite::Result<HashMap<String, i64>> {
    let wanted: std::collections::HashSet<String> = plays
        .iter()
        .flat_map(|p| p.artists.iter())
        .map(|(id, name)| artist_key(id.as_deref(), name))
        .collect();
    let mut firsts = HashMap::new();
    let mut st = c.prepare(
        "SELECT ta.artist_id, min(s.played_at) FROM scrobble s
           JOIN track_artist ta ON ta.track_id = s.track_id AND ta.role = 'artist'
          WHERE s.user_id = ?1 GROUP BY ta.artist_id",
    )?;
    let mut rows = st.query([user])?;
    while let Some(r) = rows.next()? {
        let id: String = r.get(0)?;
        if wanted.contains(&id) {
            firsts.insert(id, r.get(1)?);
        }
    }
    // Deleted songs: their artists by name.
    let mut st = c.prepare(
        "SELECT artists, min(played_at) FROM scrobble
          WHERE user_id = ?1 AND track_id IS NULL AND artists IS NOT NULL GROUP BY artists",
    )?;
    let mut rows = st.query([user])?;
    while let Some(r) = rows.next()? {
        let at: i64 = r.get(1)?;
        for name in split(r.get(0)?) {
            let key = artist_key(None, &name);
            if wanted.contains(&key) {
                let e = firsts.entry(key).or_insert(at);
                *e = (*e).min(at);
            }
        }
    }
    Ok(firsts)
}

pub async fn get(ctx: &Ctx) -> Reply {
    let period = ctx
        .params
        .get("period")
        .and_then(Period::parse)
        .ok_or_else(|| ApiError::new(Code::Generic, "period must be YYYY-MM, YYYY or all"))?;
    let (tz, tz_name) = stats::zone(ctx.params.get("tz"));
    let b = stats::bounds(&period, &tz, now(ctx));
    let before = period.previous().map(|p| stats::bounds(&p, &tz, now(ctx)));
    let user = ctx.user.id.clone();
    let mut out = ctx
        .state
        .db
        .call(move |c| {
            let plays = read_plays(c, &user, b.from, b.to)?;
            let firsts = first_plays(c, &user, &plays)?;
            let start: Option<i64> = c.query_row(
                "SELECT min(played_at) FROM scrobble WHERE user_id = ?1",
                [&user],
                |r| r.get(0),
            )?;
            let mut out = stats::aggregate(&plays, &firsts, &period, &tz, &b);
            out["historyStart"] = start.map_or(Value::Null, |s| json!(s * 1000));
            // For "more than last month": only the count, a full second reading is not needed.
            out["previous"] = match before {
                Some(p) => {
                    let plays: i64 = c.query_row(
                        "SELECT count(*) FROM scrobble
                          WHERE user_id = ?1 AND played_at >= ?2 AND played_at < ?3",
                        rusqlite::params![&user, p.from, p.to],
                        |r| r.get(0),
                    )?;
                    json!({ "plays": plays })
                }
                None => Value::Null,
            };
            Ok(out)
        })
        .await?;
    out["period"] = json!(period.to_string());
    out["tz"] = json!(tz_name);
    out["from"] = json!(b.from * 1000);
    out["to"] = json!(b.to * 1000);
    out["soFar"] = json!(b.so_far);
    Ok(one("musonicStats", out))
}

/// Year and month of a play, in `tz`.
fn month_of(at: i64, tz: &TimeZone) -> (i16, i8) {
    let z = Timestamp::from_second(at)
        .unwrap_or_default()
        .to_zoned_datetime(tz.clone());
    (z.year(), z.month())
}

pub async fn recaps(ctx: &Ctx) -> Reply {
    let (tz, _) = stats::zone(ctx.params.get("tz"));
    let user = ctx.user.id.clone();
    let times: Vec<i64> = ctx
        .state
        .db
        .call(move |c| {
            Ok(
                c.prepare("SELECT played_at FROM scrobble WHERE user_id = ?1")?
                    .query_map([&user], |r| r.get(0))?
                    .collect::<rusqlite::Result<_>>()?,
            )
        })
        .await?;
    let (this_year, this_month) = month_of(now(ctx), &tz);
    let mut months: HashMap<(i16, i8), i64> = HashMap::new();
    for at in times {
        *months.entry(month_of(at, &tz)).or_default() += 1;
    }
    let mut years: HashMap<i16, i64> = HashMap::new();
    for ((y, _), n) in &months {
        *years.entry(*y).or_default() += n;
    }
    let mut ready: Vec<(Period, i64, bool)> = Vec::new();
    for (&(year, month), &plays) in &months {
        if (year, month) < (this_year, this_month) && plays >= MONTH_RECAP {
            ready.push((Period::Month { year, month }, plays, false));
        }
    }
    for (&year, &plays) in &years {
        let open = year == this_year && this_month == 12;
        if (year < this_year || open) && plays >= YEAR_RECAP {
            ready.push((Period::Year(year), plays, open));
        }
    }
    // Newest first; a year before the months that end it.
    let rank = |p: &Period| match *p {
        Period::Year(y) => (y, 13),
        Period::Month { year, month } => (year, month),
        Period::All => (0, 0),
    };
    ready.sort_by_key(|r| std::cmp::Reverse(rank(&r.0)));
    let recap: Vec<Value> = ready
        .into_iter()
        .map(|(p, plays, so_far)| {
            json!({
                "period": p.to_string(),
                "kind": if matches!(p, Period::Year(_)) { "year" } else { "month" },
                "plays": plays,
                "soFar": so_far,
            })
        })
        .collect();
    Ok(one("musonicRecaps", json!({ "recap": recap })))
}

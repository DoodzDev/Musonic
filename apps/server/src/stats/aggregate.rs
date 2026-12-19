//! Counting the plays of a period.

use std::collections::{HashMap, HashSet};

use jiff::{Timestamp, civil::Date, tz::TimeZone};
use serde_json::{Map, Value, json};

use super::period::{Bounds, Period};

const TOP_ARTISTS: usize = 10;
const TOP_TRACKS: usize = 10;
const TOP_ALBUMS: usize = 5;
const TOP_GENRES: usize = 5;
const DISCOVERIES_SHOWN: usize = 5;

/// An artist's month: plays, milliseconds, name, id.
type MonthLeader = (i64, i64, String, Option<String>);

/// One play, as the routes read it: from the song itself, or from the copy kept when the
/// song was deleted (no ids then).
#[derive(Debug, Clone)]
pub struct Play {
    /// Seconds since 1970 (UTC).
    pub at: i64,
    pub track: Option<String>,
    pub title: String,
    /// (id, name), in credit order.
    pub artists: Vec<(Option<String>, String)>,
    /// (id, title).
    pub album: Option<(Option<String>, String)>,
    pub album_artist: String,
    pub duration_ms: i64,
    pub year: Option<i32>,
    pub genres: Vec<String>,
    pub cover: Option<String>,
}

/// Same key for an artist with or without its id, so the first plays read by the routes
/// match the plays of the period.
pub fn artist_key(id: Option<&str>, name: &str) -> String {
    match id {
        Some(id) => id.to_owned(),
        None => format!("name:{}", name.to_lowercase()),
    }
}

fn track_key(p: &Play) -> String {
    match &p.track {
        Some(id) => id.clone(),
        None => format!(
            "song:{}|{}",
            p.title.to_lowercase(),
            names(p).to_lowercase()
        ),
    }
}

fn names(p: &Play) -> String {
    p.artists
        .iter()
        .map(|(_, n)| n.as_str())
        .collect::<Vec<_>>()
        .join(", ")
}

fn minutes(ms: i64) -> i64 {
    (ms as f64 / 60_000.0).round() as i64
}

/// Plays and time of one artist, song, album or genre, with what to show of it.
struct Tally {
    plays: i64,
    ms: i64,
    name: String,
    shown: Map<String, Value>,
}

#[derive(Default)]
struct Tallies(HashMap<String, Tally>);

impl Tallies {
    fn add(
        &mut self,
        key: String,
        p: &Play,
        name: &str,
        shown: impl FnOnce() -> Map<String, Value>,
    ) {
        let t = self.0.entry(key).or_insert_with(|| Tally {
            plays: 0,
            ms: 0,
            name: name.to_owned(),
            shown: shown(),
        });
        t.plays += 1;
        t.ms += p.duration_ms;
    }

    /// Most played first, then longest, then by name.
    fn ranked(&self) -> Vec<(&String, &Tally)> {
        let mut all: Vec<_> = self.0.iter().collect();
        all.sort_by(|(_, a), (_, b)| {
            b.plays
                .cmp(&a.plays)
                .then(b.ms.cmp(&a.ms))
                .then_with(|| a.name.cmp(&b.name))
        });
        all
    }

    fn top(&self, n: usize, with_minutes: bool) -> Value {
        self.top_with(n, with_minutes, |_, _| {})
    }

    /// As [`Self::top`], `more` adding fields to each entry from its key.
    fn top_with(
        &self,
        n: usize,
        with_minutes: bool,
        more: impl Fn(&str, &mut Map<String, Value>),
    ) -> Value {
        Value::Array(
            self.ranked()
                .into_iter()
                .take(n)
                .map(|(key, t)| {
                    let mut m = t.shown.clone();
                    m.insert("plays".into(), json!(t.plays));
                    if with_minutes {
                        m.insert("minutes".into(), json!(minutes(t.ms)));
                    }
                    more(key, &mut m);
                    Value::Object(m)
                })
                .collect(),
        )
    }
}

/// An artist shows the cover of the album of its first song counted.
fn artist_shown(id: &Option<String>, name: &str, cover: Option<&String>) -> Map<String, Value> {
    let mut m = Map::new();
    if let Some(id) = id {
        m.insert("id".into(), json!(id));
    }
    m.insert("name".into(), json!(name));
    if let Some(c) = cover {
        m.insert("coverArt".into(), json!(c));
    }
    m
}

fn track_shown(p: &Play) -> Map<String, Value> {
    let mut m = Map::new();
    if let Some(id) = &p.track {
        m.insert("id".into(), json!(id));
    }
    m.insert("title".into(), json!(p.title));
    m.insert("artist".into(), json!(names(p)));
    if let Some((Some(id), _)) = &p.album {
        m.insert("albumId".into(), json!(id));
    }
    if let Some(c) = &p.cover {
        m.insert("coverArt".into(), json!(c));
    }
    m
}

fn share(part: i64, all: i64) -> f64 {
    if all == 0 {
        0.0
    } else {
        part as f64 / all as f64
    }
}

/// Counts `plays` (those of the period, in any order) in the zone `tz`. `first_plays`: the
/// first play ever of each artist of the period ([`artist_key`] → seconds), for discoveries.
pub fn aggregate(
    plays: &[Play],
    first_plays: &HashMap<String, i64>,
    period: &Period,
    tz: &TimeZone,
    b: &Bounds,
) -> Value {
    let mut artists = Tallies::default();
    let mut tracks = Tallies::default();
    let mut albums = Tallies::default();
    let mut genres: HashMap<String, (f64, String)> = HashMap::new();
    let mut genre_plays = 0i64;
    let mut album_tracks: HashMap<String, HashSet<String>> = HashMap::new();
    let mut first: Option<usize> = None;
    let mut hours = [0i64; 24];
    let mut weekdays = [0i64; 7];
    let mut months = [0i64; 12];
    let mut by_day: HashMap<Date, i64> = HashMap::new();
    let mut by_month_artist: HashMap<(i8, String), MonthLeader> = HashMap::new();
    let mut by_day_track: HashMap<(Date, String), (i64, usize)> = HashMap::new();
    let mut decades: HashMap<i32, i64> = HashMap::new();
    let mut unknown_year = 0i64;
    let mut total_ms = 0i64;
    let mut artist_days: HashMap<String, HashSet<Date>> = HashMap::new();
    let mut artist_tracks: HashMap<String, Tallies> = HashMap::new();
    let mut artist_first_seen: HashMap<String, i64> = HashMap::new();

    for (i, p) in plays.iter().enumerate() {
        let local = Timestamp::from_second(p.at)
            .unwrap_or_default()
            .to_zoned_datetime(tz.clone());
        let day = local.date();
        hours[local.hour() as usize] += 1;
        weekdays[local.weekday().to_monday_zero_offset() as usize] += 1;
        months[(local.month() - 1) as usize] += 1;
        *by_day.entry(day).or_default() += 1;
        total_ms += p.duration_ms;

        if first.is_none_or(|f| p.at < plays[f].at) {
            first = Some(i);
        }
        let tk = track_key(p);
        tracks.add(tk.clone(), p, &p.title, || track_shown(p));
        let e = by_day_track.entry((day, tk.clone())).or_insert((0, i));
        e.0 += 1;
        if let Some((id, title)) = &p.album {
            let key = match id {
                Some(id) => id.clone(),
                None => format!(
                    "album:{}|{}",
                    title.to_lowercase(),
                    p.album_artist.to_lowercase()
                ),
            };
            album_tracks
                .entry(key.clone())
                .or_default()
                .insert(tk.clone());
            albums.add(key, p, title, || {
                let mut m = Map::new();
                if let Some(id) = id {
                    m.insert("id".into(), json!(id));
                }
                m.insert("name".into(), json!(title));
                m.insert("artist".into(), json!(p.album_artist));
                if let Some(c) = &p.cover {
                    m.insert("coverArt".into(), json!(c));
                }
                m
            });
        }
        if !p.genres.is_empty() {
            // A song with n genres counts 1/n for each: six tags do not weigh six plays.
            let part = 1.0 / p.genres.len() as f64;
            genre_plays += 1;
            for g in &p.genres {
                let e = genres.entry(g.to_lowercase()).or_insert((0.0, g.clone()));
                e.0 += part;
            }
        }
        match p.year {
            // A year 0 tag means no year.
            Some(y) if y > 0 => *decades.entry(y / 10 * 10).or_default() += 1,
            _ => unknown_year += 1,
        }
        for (id, name) in &p.artists {
            let key = artist_key(id.as_deref(), name);
            artists.add(key.clone(), p, name, || {
                artist_shown(id, name, p.cover.as_ref())
            });
            artist_days.entry(key.clone()).or_default().insert(day);
            artist_tracks
                .entry(key.clone())
                .or_default()
                .add(tk.clone(), p, &p.title, || track_shown(p));
            let seen = artist_first_seen.entry(key.clone()).or_insert(p.at);
            *seen = (*seen).min(p.at);
            let m = by_month_artist.entry((local.month(), key)).or_insert((
                0,
                0,
                name.clone(),
                id.clone(),
            ));
            m.0 += 1;
            m.1 += p.duration_ms;
        }
    }

    let total = plays.len() as i64;
    let mut out = Map::new();
    let distinct_artists = artists.0.len();
    out.insert(
        "totals".into(),
        json!({
            "plays": total,
            "minutes": minutes(total_ms),
            "tracks": tracks.0.len(),
            "artists": distinct_artists,
            "albums": albums.0.len(),
            "days": by_day.len(),
        }),
    );
    out.insert(
        "topArtists".into(),
        artists.top_with(TOP_ARTISTS, true, |key, m| {
            let days = artist_days.get(key).map_or(0, HashSet::len);
            m.insert("days".into(), json!(days));
        }),
    );
    out.insert("topTracks".into(), tracks.top(TOP_TRACKS, true));
    out.insert(
        "topAlbums".into(),
        albums.top_with(TOP_ALBUMS, false, |key, m| {
            let n = album_tracks.get(key).map_or(0, HashSet::len);
            m.insert("tracks".into(), json!(n));
        }),
    );
    out.insert(
        "firstTrack".into(),
        first.map_or(Value::Null, |i| {
            let mut m = track_shown(&plays[i]);
            m.insert("at".into(), json!(plays[i].at * 1000));
            Value::Object(m)
        }),
    );
    let mut ranked_genres: Vec<_> = genres.into_values().collect();
    ranked_genres.sort_by(|a, b| b.0.total_cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    out.insert(
        "topGenres".into(),
        Value::Array(
            ranked_genres
                .into_iter()
                .take(TOP_GENRES)
                .map(|(weight, name)| {
                    json!({
                        "name": name,
                        "plays": weight.round() as i64,
                        "share": if genre_plays == 0 { 0.0 } else { weight / genre_plays as f64 },
                    })
                })
                .collect(),
        ),
    );
    out.insert("hours".into(), json!(hours));
    out.insert("weekdays".into(), json!(weekdays));

    match period {
        Period::Month { .. } => {
            let mut days = Vec::new();
            if let Some((first, after)) = period.days() {
                let mut d = first;
                while d < after {
                    days.push(json!({ "date": d.to_string(), "plays": by_day.get(&d).copied().unwrap_or(0) }));
                    match d.tomorrow() {
                        Ok(next) => d = next,
                        Err(_) => break,
                    }
                }
            }
            out.insert("days".into(), Value::Array(days));
        }
        Period::Year(year) => {
            out.insert("months".into(), json!(months));
            let mut best: HashMap<i8, MonthLeader> = HashMap::new();
            for ((month, _), v) in by_month_artist {
                let better = best.get(&month).is_none_or(|b| {
                    (v.0, v.1, std::cmp::Reverse(&v.2)) > (b.0, b.1, std::cmp::Reverse(&b.2))
                });
                if better {
                    best.insert(month, v);
                }
            }
            let mut monthly: Vec<_> = best.into_iter().collect();
            monthly.sort_by_key(|(m, _)| *m);
            out.insert(
                "monthlyTopArtists".into(),
                Value::Array(
                    monthly
                        .into_iter()
                        .map(|(m, (plays, _, name, id))| {
                            let mut a = artist_shown(&id, &name, None);
                            a.insert("plays".into(), json!(plays));
                            json!({ "month": format!("{year:04}-{m:02}"), "artist": a })
                        })
                        .collect(),
                ),
            );
        }
        Period::All => {}
    }

    let mut decades: Vec<_> = decades.into_iter().collect();
    decades.sort();
    out.insert(
        "decades".into(),
        Value::Array(
            decades
                .into_iter()
                .map(|(decade, plays)| json!({ "decade": decade, "plays": plays }))
                .collect(),
        ),
    );
    out.insert("unknownYearShare".into(), json!(share(unknown_year, total)));

    let found: Vec<Value> = artists
        .ranked()
        .into_iter()
        .filter(|(key, _)| {
            first_plays
                .get(*key)
                .is_some_and(|at| *at >= b.from && *at < b.to)
        })
        .map(|(_, t)| {
            let mut m = t.shown.clone();
            m.insert("plays".into(), json!(t.plays));
            Value::Object(m)
        })
        .collect();
    out.insert(
        "discoveries".into(),
        json!({ "count": found.len(), "artists": found.into_iter().take(DISCOVERIES_SHOWN).collect::<Vec<_>>() }),
    );

    let record = by_day
        .iter()
        .max_by(|a, b| a.1.cmp(b.1).then(b.0.cmp(a.0)))
        .map(|(d, n)| json!({ "date": d.to_string(), "plays": n }));
    out.insert("recordDay".into(), record.unwrap_or(Value::Null));

    let repeat = by_day_track
        .iter()
        .filter(|(_, (n, _))| *n >= 2)
        .max_by(|a, b| a.1.0.cmp(&b.1.0).then(b.0.0.cmp(&a.0.0)))
        .map(|((d, _), (n, i))| {
            let mut m = track_shown(&plays[*i]);
            m.remove("id");
            m.remove("albumId");
            m.insert("date".into(), json!(d.to_string()));
            m.insert("plays".into(), json!(n));
            Value::Object(m)
        });
    out.insert("onRepeat".into(), repeat.unwrap_or(Value::Null));

    let card = artists.ranked().first().map(|(key, t)| {
        let mut m = t.shown.clone();
        let first = first_plays
            .get(*key)
            .or_else(|| artist_first_seen.get(*key))
            .copied()
            .unwrap_or_default();
        m.insert("firstPlayedAt".into(), json!(first * 1000));
        let top_track = artist_tracks.get(*key).and_then(|t| {
            t.ranked()
                .first()
                .map(|(_, s)| json!({ "title": s.name, "plays": s.plays }))
        });
        m.insert("topTrack".into(), top_track.unwrap_or(Value::Null));
        m.insert(
            "days".into(),
            json!(artist_days.get(*key).map_or(0, HashSet::len)),
        );
        m.insert("plays".into(), json!(t.plays));
        m.insert("minutes".into(), json!(minutes(t.ms)));
        Value::Object(m)
    });
    out.insert("topArtistCard".into(), card.unwrap_or(Value::Null));
    Value::Object(out)
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;
    use crate::stats::{Period, bounds, zone};

    fn at(s: &str) -> i64 {
        s.parse::<jiff::Timestamp>().unwrap().as_second()
    }

    fn play(when: &str, track: &str, artists: &[(&str, &str)], genre: &str, year: i32) -> Play {
        Play {
            at: at(when),
            track: Some(track.into()),
            title: track.to_uppercase(),
            artists: artists
                .iter()
                .map(|(id, name)| (Some((*id).into()), (*name).into()))
                .collect(),
            album: Some((Some(format!("al-{track}")), format!("Album {track}"))),
            album_artist: artists[0].1.into(),
            duration_ms: 180_000,
            year: Some(year),
            genres: vec![genre.into()],
            cover: Some(format!("al-{track}")),
        }
    }

    fn run(plays: &[Play], period: &str, firsts: &HashMap<String, i64>) -> serde_json::Value {
        let p = Period::parse(period).unwrap();
        let (tz, _) = zone(Some("Europe/Paris"));
        let b = bounds(&p, &tz, at("2027-06-01T00:00:00Z"));
        aggregate(plays, firsts, &p, &tz, &b)
    }

    #[test]
    fn a_play_at_00_30_paris_counts_for_the_local_day() {
        let s = run(
            &[play(
                "2026-12-01T23:30:00Z",
                "a",
                &[("dp", "Daft Punk")],
                "Electro",
                2013,
            )],
            "2026-12",
            &HashMap::new(),
        );
        assert_eq!(s["hours"][0], 1);
        assert_eq!(
            s["days"][1],
            serde_json::json!({ "date": "2026-12-02", "plays": 1 })
        );
        assert_eq!(s["days"].as_array().unwrap().len(), 31);
        // Wednesday 2 December: 0 = Monday.
        assert_eq!(s["weekdays"][2], 1);
    }

    #[test]
    fn dst_night_keeps_hours_right() {
        let a = &[("dp", "Daft Punk")];
        let s = run(
            &[
                play("2026-03-29T00:30:00Z", "a", a, "Electro", 2013),
                play("2026-03-29T01:30:00Z", "b", a, "Electro", 2013),
            ],
            "2026-03",
            &HashMap::new(),
        );
        assert_eq!(s["hours"][1], 1);
        assert_eq!(s["hours"][3], 1);
    }

    #[test]
    fn a_song_with_two_genres_counts_half_for_each() {
        let dp = &[("dp", "Daft Punk")];
        let mut two = play("2026-05-01T10:00:00Z", "a", dp, "Electro", 2013);
        two.genres = vec!["Electro".into(), "House".into()];
        let mut unknown = play("2026-05-03T10:00:00Z", "c", dp, "Electro", 2013);
        unknown.genres = vec![];
        let electro = play("2026-05-02T10:00:00Z", "b", dp, "Electro", 2013);
        let s = run(&[electro, two, unknown], "2026", &HashMap::new());
        // Shares of the plays whose genre is known: 1 + 1/2 Electro, 1/2 House.
        assert_eq!(s["topGenres"][0]["name"], "Electro");
        assert_eq!(s["topGenres"][0]["share"], 0.75);
        assert_eq!(s["topGenres"][1]["name"], "House");
        assert_eq!(s["topGenres"][1]["share"], 0.25);
    }

    #[test]
    fn a_year_0_tag_is_an_unknown_year() {
        let dp = &[("dp", "Daft Punk")];
        let s = run(
            &[play("2026-05-01T10:00:00Z", "a", dp, "Electro", 0)],
            "2026",
            &HashMap::new(),
        );
        assert_eq!(s["decades"], serde_json::json!([]));
        assert_eq!(s["unknownYearShare"], 1.0);
    }

    #[test]
    fn tops_tell_days_songs_and_the_first_song() {
        let dp = &[("dp", "Daft Punk")];
        let a = play("2026-05-01T10:00:00Z", "a", dp, "Electro", 2013);
        let mut b = play("2026-05-02T10:00:00Z", "b", dp, "Electro", 2013);
        b.album = a.album.clone();
        let again = play("2026-05-02T11:00:00Z", "a", dp, "Electro", 2013);
        let s = run(&[b, again, a], "2026", &HashMap::new());
        assert_eq!(s["topArtists"][0]["days"], 2);
        assert_eq!(s["topAlbums"][0]["plays"], 3);
        assert_eq!(s["topAlbums"][0]["tracks"], 2);
        assert_eq!(s["firstTrack"]["title"], "A");
        assert_eq!(s["firstTrack"]["artist"], "Daft Punk");
    }

    #[test]
    fn tops_count_each_artist_of_a_song() {
        let s = run(
            &[
                play(
                    "2026-05-01T10:00:00Z",
                    "gl",
                    &[("dp", "Daft Punk"), ("pw", "Pharrell Williams")],
                    "Electro",
                    2013,
                ),
                play(
                    "2026-05-02T10:00:00Z",
                    "gl",
                    &[("dp", "Daft Punk"), ("pw", "Pharrell Williams")],
                    "Electro",
                    2013,
                ),
                play(
                    "2026-05-02T11:00:00Z",
                    "hp",
                    &[("sr", "Sigur Rós")],
                    "Post-rock",
                    2005,
                ),
            ],
            "2026",
            &HashMap::new(),
        );
        let artists = s["topArtists"].as_array().unwrap();
        assert_eq!(artists.len(), 3);
        assert_eq!(artists[0]["name"], "Daft Punk");
        assert_eq!(artists[0]["plays"], 2);
        assert_eq!(artists[1]["name"], "Pharrell Williams");
        assert_eq!(artists[1]["plays"], 2);
        assert_eq!(s["topTracks"][0]["title"], "GL");
        assert_eq!(s["topTracks"][0]["artist"], "Daft Punk, Pharrell Williams");
        assert_eq!(s["topTracks"][0]["plays"], 2);
        assert_eq!(s["totals"]["plays"], 3);
        assert_eq!(s["totals"]["minutes"], 9);
        assert_eq!(s["totals"]["artists"], 3);
        assert_eq!(s["totals"]["days"], 2);
        assert_eq!(s["topGenres"][0]["name"], "Electro");
        assert_eq!(s["topGenres"][0]["share"], 2.0 / 3.0);
        assert_eq!(s["months"][4], 3);
        assert_eq!(s["monthlyTopArtists"][0]["month"], "2026-05");
        assert_eq!(s["monthlyTopArtists"][0]["artist"]["name"], "Daft Punk");
        assert_eq!(
            s["decades"],
            serde_json::json!([{ "decade": 2000, "plays": 1 }, { "decade": 2010, "plays": 2 }])
        );
        assert_eq!(
            s["recordDay"],
            serde_json::json!({ "date": "2026-05-02", "plays": 2 })
        );
        assert!(s["onRepeat"].is_null(), "no song twice the same day");
        assert_eq!(s["topArtistCard"]["name"], "Daft Punk");
        assert_eq!(s["topArtistCard"]["days"], 2);
        assert_eq!(s["topArtistCard"]["topTrack"]["title"], "GL");
    }

    #[test]
    fn discoveries_need_a_first_play_inside_the_period() {
        let firsts = HashMap::from([
            ("dp".to_owned(), at("2025-01-01T00:00:00Z")),
            ("sr".to_owned(), at("2026-02-01T00:00:00Z")),
        ]);
        let s = run(
            &[
                play(
                    "2026-02-01T00:00:00Z",
                    "hp",
                    &[("sr", "Sigur Rós")],
                    "Post-rock",
                    2005,
                ),
                play(
                    "2026-02-02T00:00:00Z",
                    "gl",
                    &[("dp", "Daft Punk")],
                    "Electro",
                    2013,
                ),
            ],
            "2026",
            &firsts,
        );
        assert_eq!(s["discoveries"]["count"], 1);
        assert_eq!(s["discoveries"]["artists"][0]["name"], "Sigur Rós");
        assert_eq!(s["topArtistCard"]["name"], "Daft Punk");
        assert_eq!(
            s["topArtistCard"]["firstPlayedAt"],
            at("2025-01-01T00:00:00Z") * 1000,
            "the first play ever, not the first of the period"
        );
    }

    #[test]
    fn a_song_played_again_the_same_day_is_on_repeat() {
        let a = &[("dp", "Daft Punk")];
        let s = run(
            &[
                play("2026-05-01T10:00:00Z", "gl", a, "Electro", 2013),
                play("2026-05-01T11:00:00Z", "gl", a, "Electro", 2013),
                play("2026-05-01T12:00:00Z", "gl", a, "Electro", 2013),
            ],
            "2026-05",
            &HashMap::new(),
        );
        assert_eq!(s["onRepeat"]["title"], "GL");
        assert_eq!(s["onRepeat"]["plays"], 3);
        assert_eq!(s["onRepeat"]["date"], "2026-05-01");
    }

    #[test]
    fn a_play_without_year_is_counted_apart() {
        let mut p = play(
            "2026-05-01T10:00:00Z",
            "x",
            &[("dp", "Daft Punk")],
            "Electro",
            2013,
        );
        p.year = None;
        let s = run(&[p], "2026", &HashMap::new());
        assert_eq!(s["decades"], serde_json::json!([]));
        assert_eq!(s["unknownYearShare"], 1.0);
    }

    #[test]
    fn empty_period_gives_zeroes_and_empty_lists() {
        let s = run(&[], "2026-12", &HashMap::new());
        assert_eq!(s["totals"]["plays"], 0);
        assert_eq!(s["topArtists"], serde_json::json!([]));
        assert_eq!(s["hours"].as_array().unwrap().len(), 24);
        assert!(s["recordDay"].is_null());
        assert!(s["topArtistCard"].is_null());
        assert_eq!(s["unknownYearShare"], 0.0);
    }

    #[test]
    fn a_kept_copy_of_a_deleted_song_counts_by_its_names() {
        let gone = Play {
            at: at("2026-05-01T10:00:00Z"),
            track: None,
            title: "Get Lucky".into(),
            artists: vec![(None, "Daft Punk".into())],
            album: Some((None, "RAM".into())),
            album_artist: "Daft Punk".into(),
            duration_ms: 369_000,
            year: Some(2013),
            genres: vec![],
            cover: None,
        };
        let s = run(&[gone.clone(), gone], "2026", &HashMap::new());
        assert_eq!(s["topTracks"][0]["title"], "Get Lucky");
        assert_eq!(s["topTracks"][0]["plays"], 2);
        assert!(s["topTracks"][0].get("id").is_none());
        assert_eq!(s["topArtists"][0]["name"], "Daft Punk");
        assert_eq!(s["topAlbums"][0]["name"], "RAM");
    }
}

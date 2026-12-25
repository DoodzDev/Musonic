//! `search3` / `search2`: full-text search on titles and artists (accents and case ignored,
//! each word matched as a prefix: "hopp sig" finds "Hoppípolla – Sigur Rós"). An empty query
//! lists everything, which some clients use to sync the whole library. With the online
//! catalog, results beyond the library follow the library's (see [`super::online`]).

use serde_json::{Value, json};

use super::{Ctx, Reply, model, one, online};
use crate::matcher::normalize;

/// Words of a query, each quoted (no operator injection) and prefixed: `"hopp"* "sig"*`.
fn fts_words(q: &str) -> Vec<String> {
    q.split(|c: char| !c.is_alphanumeric() && c != '\'')
        .filter(|w| !w.is_empty())
        .map(|w| format!("\"{}\"*", w.replace('"', "")))
        .collect()
}

/// `"hopp"* "sig"*`-style FTS5 query: every word anywhere in the row.
fn fts_query(q: &str) -> Option<String> {
    let words = fts_words(q);
    (!words.is_empty()).then(|| words.join(" "))
}

/// Queries that rank what a search finds, best first: the first column starts with the words
/// (`{title} : (^"hans"* "zim"*)`), then the second one does (a song by the artist typed), then
/// the first one holds them all. What is left (found by a word in the middle of an artist name,
/// or by a longer word: "angele" in "Los Angeles") comes after.
fn rank_queries(q: &str, first: &str, second: &str) -> Option<[String; 3]> {
    let words = fts_words(q);
    (!words.is_empty()).then(|| {
        let all = words.join(" ");
        [
            format!("{{{first}}} : (^{all})"),
            format!("{{{second}}} : (^{all})"),
            format!("{{{first}}} : ({all})"),
        ]
    })
}

/// Whether `typed` is `name` with a typo or two ("stromea" for "Stromae", "beyonse" for
/// "Beyoncé"): close, not the same. One edit allowed, one more every 5 letters; a swap of two
/// letters is one edit.
fn is_typo_of(typed: &str, name: &str) -> bool {
    let (typed, name) = (normalize(typed), normalize(name));
    let allowed = 1 + typed.chars().count() / 5;
    typed != name && strsim::osa_distance(&typed, &name) <= allowed
}

/// `raw` with each word the library does not know replaced by its closest one ("kitchn radio"
/// for "Kitchen Radio"), the most used first. One edit allowed from 4 letters, two from 8, so
/// that short words never turn into others. `None`: a word has nothing close, or none changed.
async fn corrected(ctx: &Ctx, raw: &str) -> anyhow::Result<Option<String>> {
    let typed: Vec<String> = raw
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(normalize)
        .collect();
    ctx.state
        .db
        .call(move |c| {
            let mut known: std::collections::HashMap<String, i64> = Default::default();
            let mut st = c.prepare(
                "SELECT term, cnt FROM temp.track_words
                 UNION ALL SELECT term, cnt FROM temp.album_words",
            )?;
            let mut rows = st.query([])?;
            while let Some(r) = rows.next()? {
                *known.entry(r.get(0)?).or_default() += r.get::<_, i64>(1)?;
            }
            let mut words = Vec::with_capacity(typed.len());
            for word in &typed {
                if known.keys().any(|k| k.starts_with(word.as_str())) {
                    words.push(word.clone());
                    continue;
                }
                let len = word.chars().count();
                let allowed = match len {
                    0..4 => return Ok(None),
                    4..8 => 1,
                    _ => 2,
                };
                let closest = known
                    .iter()
                    .filter(|(k, _)| k.chars().count().abs_diff(len) <= allowed)
                    .map(|(k, n)| (strsim::osa_distance(word, k), -n, k))
                    .filter(|(d, ..)| *d <= allowed)
                    .min();
                match closest {
                    Some((.., k)) => words.push(k.clone()),
                    None => return Ok(None),
                }
            }
            Ok((words != typed).then(|| words.join(" ")))
        })
        .await
}

/// Whether one of the online results holds every word typed: the text is then right as it is,
/// and only names something the library does not have.
fn names_typed(raw: &str, results: [&[Value]; 3]) -> bool {
    let typed = normalize(raw);
    results.into_iter().flatten().any(|v| {
        let text = ["name", "title", "artist"]
            .map(|k| v[k].as_str().unwrap_or_default())
            .join(" ");
        let text = normalize(&text);
        typed.split_whitespace().all(|w| text.contains(w))
    })
}

/// Page size asked (`*Count`): 0 to 500.
fn count(value: Option<&str>, default: i64) -> i64 {
    value
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
        .clamp(0, 500)
}

/// Rows to skip (`*Offset`): not bounded, clients page through the whole library with it.
fn offset(value: Option<&str>) -> i64 {
    value.and_then(|v| v.parse().ok()).unwrap_or(0).max(0)
}

/// Library results of a page: artists, albums, songs, and how many songs the query finds in
/// all (only counted on later pages of songs, which go on with the online catalog's after them).
type Local = (Vec<Value>, Vec<Value>, Vec<Value>, i64);

/// The library's results for `raw`, most relevant first: the name or title starting with the
/// words, then the artist starting with them (for albums and songs), then the name or title
/// holding them, then the rest; within each, the most played on this server, then the shortest
/// name (an artist named "Daft Punk" before "Daft Punk Experience"). An empty query lists
/// everything, by name.
async fn library(ctx: &Ctx, raw: &str, pages: [(i64, i64); 3]) -> anyhow::Result<Local> {
    let query = fts_query(raw);
    let ranks = (
        rank_queries(raw, "name", "name"),
        rank_queries(raw, "title", "artist_display"),
    );
    let [(ac, ao), (lc, lo), (sc, so)] = pages;
    let user = ctx.user.id.clone();
    ctx.state
        .db
        .call(move |c| {
            let page = "LIMIT ?2 OFFSET ?3";
            let tiers = |table: &str, row: &str| {
                format!(
                    "CASE WHEN {row} IN (SELECT rowid FROM {table} WHERE {table} MATCH ?5) THEN 0
                          WHEN {row} IN (SELECT rowid FROM {table} WHERE {table} MATCH ?6) THEN 1
                          WHEN {row} IN (SELECT rowid FROM {table} WHERE {table} MATCH ?7) THEN 2
                          ELSE 3 END"
                )
            };
            let (artists, albums, songs) = match (&query, &ranks) {
                (Some(q), (Some([n0, n1, n2]), Some([t0, t1, t2]))) => (
                    model::artists(
                        c,
                        "ar.rowid IN (SELECT rowid FROM artist_fts WHERE artist_fts MATCH ?4)",
                        &format!(
                            "{}, length(ar.name), ar.name COLLATE NOCASE",
                            tiers("artist_fts", "ar.rowid")
                        ),
                        page,
                        &[&user, &ac, &ao, q, n0, n1, n2],
                    )?,
                    model::albums(
                        c,
                        "al.rowid IN (SELECT rowid FROM album_fts WHERE album_fts MATCH ?4)",
                        &format!(
                            "{}, (SELECT count(*) FROM scrobble s JOIN track t2 ON t2.id = s.track_id
                                  WHERE t2.album_id = al.id) DESC, al.title COLLATE NOCASE",
                            tiers("album_fts", "al.rowid")
                        ),
                        page,
                        &[&user, &lc, &lo, q, t0, t1, t2],
                    )?,
                    model::songs(
                        c,
                        &format!(
                            "{} AND t.rowid IN (SELECT rowid FROM track_fts WHERE track_fts MATCH ?4)",
                            model::HAS_FILE
                        ),
                        &format!(
                            "{}, (SELECT count(*) FROM scrobble s WHERE s.track_id = t.id) DESC,
                             t.title COLLATE NOCASE LIMIT ?2 OFFSET ?3",
                            tiers("track_fts", "t.rowid")
                        ),
                        &[&user, &sc, &so, q, t0, t1, t2],
                    )?,
                ),
                _ => (
                    model::artists(c, "1", "ar.name COLLATE NOCASE", page, &[&user, &ac, &ao])?,
                    model::albums(c, "1", "al.title COLLATE NOCASE", page, &[&user, &lc, &lo])?,
                    model::songs(
                        c,
                        model::HAS_FILE,
                        "t.title COLLATE NOCASE LIMIT ?2 OFFSET ?3",
                        &[&user, &sc, &so],
                    )?,
                ),
            };
            let found: i64 = match (&query, so > 0) {
                (Some(q), true) => c.query_row(
                    "SELECT count(*) FROM track_fts WHERE track_fts MATCH ?1",
                    [q],
                    |r| r.get(0),
                )?,
                _ => 0,
            };
            Ok((artists, albums, songs, found))
        })
        .await
}

pub async fn search(ctx: &Ctx, key: &str) -> Reply {
    let raw = ctx
        .params
        .get("query")
        .unwrap_or_default()
        .trim()
        .trim_matches('"')
        .to_owned();
    let pages = [
        ("artistCount", "artistOffset"),
        ("albumCount", "albumOffset"),
        ("songCount", "songOffset"),
    ]
    .map(|(c, o)| (count(ctx.params.get(c), 20), offset(ctx.params.get(o))));
    let [(ac, ao), (lc, lo), (sc, so)] = pages;
    let (mut artists, mut albums, mut songs, found) = library(ctx, &raw, pages).await?;
    // Online results after the library's, up to the count asked in all: artists and albums on
    // their first page, songs on every page (a results list that loads more as it scrolls goes
    // on with the catalog's, from where the library's ended).
    if fts_query(&raw).is_some() {
        let left = |asked: i64, got: usize| (asked - got as i64).max(0);
        let counts = (
            if ao == 0 { left(ac, artists.len()) } else { 0 },
            if lo == 0 { left(lc, albums.len()) } else { 0 },
            left(sc, songs.len()),
        );
        let song_index = (so - found).max(0);
        let (mut more_artists, mut more_albums, mut more_songs) =
            online::search_more(ctx, &raw, counts, song_index, (&artists, &albums, &songs)).await;
        // A typo ("stromea"): the library finds nothing, the online catalog finds the artist
        // ("Stromae"). The library's results for that name then come first, so its songs play
        // from their files, and online results it holds are left out.
        let first_page = ao == 0 && lo == 0 && so == 0;
        let nothing = artists.is_empty() && albums.is_empty() && songs.is_empty();
        if first_page && nothing {
            let mut meant = more_artists
                .first()
                .and_then(|a| a["name"].as_str())
                .filter(|name| is_typo_of(&raw, name))
                .map(str::to_owned);
            // Else a typo in a title, or no catalog: the library's own words.
            if meant.is_none() && !names_typed(&raw, [&more_artists, &more_albums, &more_songs]) {
                meant = corrected(ctx, &raw).await?;
            }
            if let Some(meant) = meant {
                let (a, l, s, _) = library(ctx, &meant, pages).await?;
                if !(a.is_empty() && l.is_empty() && s.is_empty()) {
                    (more_artists, more_albums, more_songs) = online::without_local(
                        (more_artists, more_albums, more_songs),
                        (&a, &l, &s),
                    );
                    more_artists.truncate(left(ac, a.len()) as usize);
                    more_albums.truncate(left(lc, l.len()) as usize);
                    more_songs.truncate(left(sc, s.len()) as usize);
                    (artists, albums, songs) = (a, l, s);
                }
            }
        }
        artists.extend(more_artists);
        albums.extend(more_albums);
        songs.extend(more_songs);
    }
    Ok(one(
        key,
        json!({ "artist": artists, "album": if key == "searchResult2" {
            let mut albums = albums;
            model::as_child(&mut albums);
            albums
        } else {
            albums
        }, "song": songs }),
    ))
}

#[cfg(test)]
mod tests {
    use super::{count, fts_query, is_typo_of, offset, rank_queries};

    #[test]
    fn pages_go_past_500_rows() {
        assert_eq!(count(Some("9999"), 20), 500);
        assert_eq!(count(None, 20), 20);
        assert_eq!(count(Some("-3"), 20), 0);
        assert_eq!(offset(Some("1500")), 1500, "the 4th page of 500 songs");
        assert_eq!(offset(Some("-1")), 0);
        assert_eq!(offset(Some("x")), 0);
    }

    #[test]
    fn builds_safe_prefix_queries() {
        assert_eq!(fts_query("hopp sig").as_deref(), Some("\"hopp\"* \"sig\"*"));
        assert_eq!(
            fts_query("AC/DC \"OR\" NEAR(").as_deref(),
            Some("\"AC\"* \"DC\"* \"OR\"* \"NEAR\"*")
        );
        assert_eq!(fts_query("  -- "), None);
        assert_eq!(
            rank_queries("daft pu", "title", "artist_display"),
            Some([
                "{title} : (^\"daft\"* \"pu\"*)".to_owned(),
                "{artist_display} : (^\"daft\"* \"pu\"*)".to_owned(),
                "{title} : (\"daft\"* \"pu\"*)".to_owned(),
            ])
        );
        assert_eq!(rank_queries(" ", "name", "name"), None);
    }

    #[test]
    fn typos() {
        assert!(is_typo_of("stromea", "Stromae"));
        assert!(is_typo_of("beyonse", "Beyoncé"));
        assert!(is_typo_of("daft pnk", "Daft Punk"));
        assert!(!is_typo_of("angele", "Angèle"), "the same name");
        assert!(!is_typo_of("one more", "Daft Punk"));
        assert!(!is_typo_of("pnl", "SCH"));
    }
}

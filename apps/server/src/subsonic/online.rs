//! Online items through the Subsonic API: `dz-…` ids turned into library tracks when used,
//! online songs, albums and artists shown, search results beyond the library.

use std::{
    collections::{HashMap, HashSet},
    time::Duration,
};

use rusqlite::OptionalExtension;
use serde_json::{Value, json};
use tokio::time::timeout;

use super::{ApiError, Code, Ctx, model};
use crate::{
    matcher::normalize,
    online::{
        Deezer, OnlineId,
        deezer::{DzAlbum, DzArtist, DzTrack},
        render, store,
    },
};

/// The online catalog, when enabled and allowed for this user.
async fn catalog(ctx: &Ctx) -> Result<&Deezer, ApiError> {
    let dz = ctx
        .state
        .online
        .as_deref()
        .ok_or_else(|| ApiError::not_found("Online item"))?;
    if !ctx.limits().await.can_online {
        return Err(ApiError::not_found("Online item"));
    }
    Ok(dz)
}

fn unavailable(e: anyhow::Error) -> ApiError {
    tracing::warn!("online catalog: {e:#}");
    ApiError::new(
        Code::Generic,
        "The online catalog is unavailable, try again later",
    )
}

/// Library ids for `ids`, in order: library ids as they are, `dz-track-…` ones stored first
/// when new (see [`crate::online`]).
pub async fn resolve_tracks(ctx: &Ctx, ids: Vec<String>) -> Result<Vec<String>, ApiError> {
    let online: Vec<u64> = ids
        .iter()
        .filter_map(|id| match OnlineId::parse(id) {
            Some(OnlineId::Track(n)) => Some(n),
            _ => None,
        })
        .collect();
    if online.is_empty() {
        return Ok(ids);
    }
    let wanted = online.clone();
    let mut known: HashMap<u64, String> = ctx
        .state
        .db
        .call(move |c| {
            let mut out = HashMap::new();
            for n in wanted {
                if let Some(id) = store::known_track(c, n)? {
                    out.insert(n, id);
                }
            }
            Ok(out)
        })
        .await?;
    let mut fetched: Vec<DzTrack> = Vec::new();
    for n in online.iter().filter(|n| !known.contains_key(n)) {
        if fetched.iter().any(|t| t.id == *n) {
            continue;
        }
        match catalog(ctx).await?.track(*n).await.map_err(unavailable)? {
            Some(t) => fetched.push(t),
            None => {
                return Err(ApiError::new(
                    Code::NotFound,
                    format!("Song not found: {}", crate::online::track_id(*n)),
                ));
            }
        }
    }
    if !fetched.is_empty() {
        let stored: Vec<(u64, String)> = ctx
            .state
            .db
            .call(move |c| {
                let tx = c.transaction()?;
                let mut out = Vec::new();
                for t in &fetched {
                    out.push((t.id, store::store_track(&tx, t)?));
                }
                tx.commit()?;
                Ok(out)
            })
            .await?;
        known.extend(stored);
    }
    Ok(ids
        .into_iter()
        .map(|id| match OnlineId::parse(&id) {
            Some(OnlineId::Track(n)) => known.get(&n).cloned().unwrap_or(id),
            _ => id,
        })
        .collect())
}

/// An online album stored in the library (its songs stored as tracks without a file): the
/// album's library id and its tracks' ids.
pub async fn resolve_album(ctx: &Ctx, n: u64) -> Result<(String, Vec<String>), ApiError> {
    let a = catalog(ctx)
        .await?
        .album(n)
        .await
        .map_err(unavailable)?
        .ok_or_else(|| ApiError::not_found("Album"))?;
    let ids = a
        .tracks
        .data
        .iter()
        .map(|t| crate::online::track_id(t.id))
        .collect();
    let tracks = resolve_tracks(ctx, ids).await?;
    let first = tracks.first().cloned();
    let album: Option<String> = ctx
        .state
        .db
        .call(move |c| {
            if let Some(id) = store::known_album(c, n)? {
                return Ok(Some(id));
            }
            // An album the songs were linked to in the library.
            Ok(match first {
                Some(t) => c
                    .query_row("SELECT album_id FROM track WHERE id = ?1", [&t], |r| {
                        r.get(0)
                    })
                    .optional()?
                    .flatten(),
                None => None,
            })
        })
        .await?;
    let album = album.ok_or_else(|| ApiError::not_found("Album"))?;
    Ok((album, tracks))
}

/// An online artist stored in the library: their library id.
pub async fn resolve_artist(ctx: &Ctx, n: u64) -> Result<String, ApiError> {
    let a = catalog(ctx)
        .await?
        .artist(n)
        .await
        .map_err(unavailable)?
        .ok_or_else(|| ApiError::not_found("Artist"))?;
    Ok(ctx
        .state
        .db
        .call(move |c| {
            let tx = c.transaction()?;
            let id = crate::library::scanner::upsert_artist(&tx, &a.name)?;
            tx.execute(
                "INSERT OR IGNORE INTO artist_source(provider, provider_id, artist_id) VALUES (?1, ?2, ?3)",
                rusqlite::params![crate::online::DEEZER, n.to_string(), id],
            )?;
            if let Some(pic) = &a.picture_xl {
                tx.execute(
                    "UPDATE artist SET image_url = ?2 WHERE id = ?1 AND image_url IS NULL",
                    rusqlite::params![id, pic],
                )?;
            }
            tx.commit()?;
            Ok(id)
        })
        .await?)
}

/// Online tracks as songs: the library's song when the track is known, else the online one.
async fn songs(
    ctx: &Ctx,
    tracks: &[DzTrack],
    album: Option<&DzAlbum>,
) -> Result<Vec<Value>, ApiError> {
    let ids: Vec<u64> = tracks.iter().map(|t| t.id).collect();
    let user = ctx.user.id.clone();
    let mut library: HashMap<u64, Value> = ctx
        .state
        .db
        .call(move |c| {
            let mut out = HashMap::new();
            for n in ids {
                let Some(id) = store::known_track(c, n)? else {
                    continue;
                };
                if let Some(s) = model::songs(
                    c,
                    &format!("t.id = ?2 AND {}", model::PLAYABLE),
                    "t.id",
                    &[&user, &id],
                )?
                .into_iter()
                .next()
                {
                    out.insert(n, s);
                }
            }
            Ok(out)
        })
        .await?;
    Ok(tracks
        .iter()
        .map(|t| {
            library
                .remove(&t.id)
                .unwrap_or_else(|| render::song(t, album))
        })
        .collect())
}

pub async fn get_song(ctx: &Ctx, n: u64) -> Result<Value, ApiError> {
    let t = catalog(ctx)
        .await?
        .track(n)
        .await
        .map_err(unavailable)?
        .ok_or_else(|| ApiError::not_found("Song"))?;
    Ok(songs(ctx, std::slice::from_ref(&t), None).await?.remove(0))
}

/// An online album with its songs; `shown_id` = the id the client asked for.
pub async fn get_album(ctx: &Ctx, n: u64, shown_id: &str) -> Result<Value, ApiError> {
    let a = catalog(ctx)
        .await?
        .album(n)
        .await
        .map_err(unavailable)?
        .ok_or_else(|| ApiError::not_found("Album"))?;
    let mut album = render::album(&a, Some(shown_id));
    album["song"] = json!(songs(ctx, &a.tracks.data, Some(&a)).await?);
    Ok(album)
}

/// An online artist with their albums.
pub async fn get_artist(ctx: &Ctx, n: u64, shown_id: &str) -> Result<Value, ApiError> {
    let dz = catalog(ctx).await?;
    let (artist, albums) = tokio::join!(dz.artist(n), dz.artist_albums(n));
    let a = artist
        .map_err(unavailable)?
        .ok_or_else(|| ApiError::not_found("Artist"))?;
    let albums: Vec<Value> = albums
        .unwrap_or_default()
        .iter()
        .map(|al| {
            let mut v = render::album(al, None);
            // Albums of an artist page come without their artist.
            if al.artist.is_none() {
                v["artist"] = json!(a.name);
                v["artistId"] = json!(shown_id);
            }
            v
        })
        .collect();
    let mut artist = render::artist(&a, Some(shown_id));
    artist["albumCount"] = json!(albums.len());
    artist["album"] = json!(albums);
    Ok(artist)
}

/// Albums of the online catalog for the page of a library artist, so one page shows the whole
/// discography: the online artist with the same name, and, when the library has albums of it,
/// one of them in common (a namesake is not mixed in). Albums already in the library are left
/// out. Never fails: without the catalog or a match, nothing is added.
pub async fn more_artist_albums(ctx: &Ctx, name: &str, local_albums: &[Value]) -> Vec<Value> {
    let Some(dz) = ctx.state.online.as_deref() else {
        return vec![];
    };
    let wanted = normalize(name);
    if wanted.is_empty() || !ctx.limits().await.can_online {
        return vec![];
    }
    let Ok(found) = dz.search_artists(name, 5).await else {
        return vec![];
    };
    let Some(a) = found.into_iter().find(|a| normalize(&a.name) == wanted) else {
        return vec![];
    };
    let Ok(albums) = dz.artist_albums(a.id).await else {
        return vec![];
    };
    let local: HashSet<String> = local_albums
        .iter()
        .map(|v| normalize(v["name"].as_str().unwrap_or_default()))
        .collect();
    if !local.is_empty()
        && !albums
            .iter()
            .any(|al| local.contains(&normalize(&al.title)))
    {
        return vec![];
    }
    let shown = crate::online::artist_id(a.id);
    albums
        .iter()
        .filter(|al| !local.contains(&normalize(&al.title)))
        .map(|al| {
            let mut v = render::album(al, None);
            if al.artist.is_none() {
                v["artist"] = json!(a.name);
                v["artistId"] = json!(shown);
            }
            v
        })
        .collect()
}

/// Picture of an online item: album cover, artist photo, a track's album cover.
pub async fn cover_url(ctx: &Ctx, item: OnlineId) -> Result<Option<String>, ApiError> {
    let dz = catalog(ctx).await?;
    Ok(match item {
        OnlineId::Album(n) => dz
            .album(n)
            .await
            .map_err(unavailable)?
            .and_then(|a| a.cover_xl),
        OnlineId::Artist(n) => dz
            .artist(n)
            .await
            .map_err(unavailable)?
            .and_then(|a| a.picture_xl),
        OnlineId::Track(n) => dz
            .track(n)
            .await
            .map_err(unavailable)?
            .and_then(|t| t.album)
            .and_then(|a| a.cover_xl),
    })
}

/// The Deezer album / artist behind a canonical id, for library items known only online.
pub async fn source_of(ctx: &Ctx, kind: &'static str, id: &str) -> Result<Option<u64>, ApiError> {
    let (table, column) = match kind {
        "album" => ("album_source", "album_id"),
        _ => ("artist_source", "artist_id"),
    };
    let id = id.to_owned();
    Ok(ctx
        .state
        .db
        .call(move |c| Ok(store::source_of(c, table, column, &id)?))
        .await?)
}

/// How long a search waits for the online catalog. The library's results wait for it, so a slow
/// catalog (its own limit is 8 s) made every search slow: past this, the search answers with the
/// library alone.
const SEARCH_WAIT: Duration = Duration::from_millis(2500);

/// Search results beyond the library, after the local ones (first page only). Items already in
/// the local results are left out. Never fails: without the catalog (or when it is slower than
/// [`SEARCH_WAIT`]), nothing is added.
pub async fn search_more(
    ctx: &Ctx,
    query: &str,
    counts: (i64, i64, i64),
    song_index: i64,
    local: (&[Value], &[Value], &[Value]),
) -> (Vec<Value>, Vec<Value>, Vec<Value>) {
    let Some(dz) = ctx.state.online.as_deref() else {
        return Default::default();
    };
    if !ctx.limits().await.can_online {
        return Default::default();
    }
    let (ac, lc, sc) = counts;
    let (artists, albums, tracks) = tokio::join!(
        async {
            if ac > 0 {
                timeout(SEARCH_WAIT, dz.search_artists(query, ac))
                    .await
                    .unwrap_or_else(|_| Ok(vec![]))
            } else {
                Ok(vec![])
            }
        },
        async {
            if lc > 0 {
                timeout(SEARCH_WAIT, dz.search_albums(query, lc))
                    .await
                    .unwrap_or_else(|_| Ok(vec![]))
            } else {
                Ok(vec![])
            }
        },
        async {
            if sc > 0 {
                timeout(SEARCH_WAIT, dz.search_tracks_from(query, sc, song_index))
                    .await
                    .unwrap_or_else(|_| Ok(vec![]))
            } else {
                Ok(vec![])
            }
        },
    );
    let artists = artists
        .unwrap_or_else(|e| {
            tracing::debug!("online artist search: {e:#}");
            vec![]
        })
        .iter()
        .map(|a| render::artist(a, None))
        .collect();
    let albums = albums
        .unwrap_or_default()
        .iter()
        .map(|a| render::album(a, None))
        .collect();
    let tracks = tracks.unwrap_or_default();
    let songs = songs(ctx, &tracks, None).await.unwrap_or_default();
    without_local((artists, albums, songs), local)
}

/// Online search results without those already in the library's (`local`), and each artist or
/// album once: the catalog can answer the same name twice (three artists "PNL").
pub fn without_local(
    online: (Vec<Value>, Vec<Value>, Vec<Value>),
    local: (&[Value], &[Value], &[Value]),
) -> (Vec<Value>, Vec<Value>, Vec<Value>) {
    // Title and main artist: online search results credit the main artist only.
    let key = |v: &Value, name: &str| {
        let artist = v["artist"].as_str().unwrap_or_default();
        format!(
            "{}\u{1f}{}",
            normalize(v[name].as_str().unwrap_or_default()),
            normalize(artist.split('•').next().unwrap_or_default())
        )
    };
    let (local_artists, local_albums, local_songs) = local;
    let mut seen_artists: HashSet<String> = local_artists.iter().map(|a| key(a, "name")).collect();
    let mut seen_albums: HashSet<String> = local_albums.iter().map(|a| key(a, "name")).collect();
    let seen_songs: HashSet<&str> = local_songs
        .iter()
        .filter_map(|s| s["id"].as_str())
        .collect();
    let same_songs: HashSet<String> = local_songs.iter().map(|s| key(s, "title")).collect();
    let (artists, albums, songs) = online;
    (
        artists
            .into_iter()
            .filter(|a| seen_artists.insert(key(a, "name")))
            .collect(),
        albums
            .into_iter()
            .filter(|a| seen_albums.insert(key(a, "name")))
            .collect(),
        songs
            .into_iter()
            .filter(|s| {
                !s["id"].as_str().is_some_and(|id| seen_songs.contains(id))
                    && !same_songs.contains(&key(s, "title"))
            })
            .collect(),
    )
}

/// The online artist of a radio seed (the artist of an online track, album or artist) and the
/// track's title. `None` without the catalog, or when Deezer does not answer.
pub async fn radio_artist(ctx: &Ctx, item: OnlineId) -> Option<(u64, String, Option<String>)> {
    let dz = catalog(ctx).await.ok()?;
    let (artist, title) = match item {
        OnlineId::Track(n) => {
            let t = dz.track(n).await.ok()??;
            (t.artist?, Some(t.title))
        }
        OnlineId::Album(n) => (dz.album(n).await.ok()??.artist?, None),
        OnlineId::Artist(n) => (dz.artist(n).await.ok()??, None),
    };
    Some((artist.id, artist.name, title))
}

/// The online artist named exactly `name` (case, accents and punctuation ignored).
pub async fn find_artist(ctx: &Ctx, name: &str) -> Option<u64> {
    let wanted = normalize(name);
    if wanted.is_empty() {
        return None;
    }
    let dz = catalog(ctx).await.ok()?;
    let found = dz.search_artists(name, 5).await.ok()?;
    found
        .into_iter()
        .find(|a| normalize(&a.name) == wanted)
        .map(|a| a.id)
}

/// What a radio draws from online, around one artist.
#[derive(Debug, Default)]
pub struct RadioPool {
    /// The artist's own online radio (them and artists like them), as Deezer orders it.
    pub radio: Vec<Value>,
    /// Artists like them, closest first (normalized names).
    pub related: Vec<String>,
    /// The radios of a few of those artists: (their rank in `related`, songs).
    pub around: Vec<(usize, Vec<Value>)>,
}

/// The online pool of a radio around `artist`: its radio, the artists like them and the radios
/// of `around` of them, picked at random among the closest, so each refill brings new songs.
/// Library songs stand where the library has them. Without the catalog, or when Deezer does not
/// answer, what could be had (possibly nothing).
pub async fn radio_pool(ctx: &Ctx, artist: u64, limit: i64, around: usize) -> RadioPool {
    let Ok(dz) = catalog(ctx).await else {
        return RadioPool::default();
    };
    let (radio, related) = tokio::join!(
        dz.artist_radio(artist, limit),
        dz.artist_related(artist, RADIO_RELATED)
    );
    let radio = radio.unwrap_or_else(|e| {
        tracing::warn!("online radio: {e:#}");
        vec![]
    });
    let related = related.unwrap_or_else(|e| {
        tracing::debug!("online radio, related artists: {e:#}");
        vec![]
    });
    let picked: Vec<usize> = {
        use rand::seq::SliceRandom;
        let mut closest: Vec<usize> = (0..related.len().min(RADIO_AROUND_FROM)).collect();
        closest.shuffle(&mut rand::thread_rng());
        closest.truncate(around);
        closest
    };
    let others = futures_util::future::join_all(
        picked
            .iter()
            .map(|&i| dz.artist_radio(related[i].id, RADIO_AROUND_SONGS)),
    )
    .await;
    let mut pool = RadioPool {
        radio: songs_of(ctx, &radio).await,
        related: related.iter().map(|a| normalize(&a.name)).collect(),
        around: Vec::with_capacity(picked.len()),
    };
    for (i, tracks) in picked.into_iter().zip(others) {
        match tracks {
            Ok(tracks) => pool.around.push((i, songs_of(ctx, &tracks).await)),
            Err(e) => tracing::debug!("online radio around: {e:#}"),
        }
    }
    pool
}

/// Artists like the radio's one asked online, and among how many of the closest the radios
/// mixed in are picked, with how many songs each.
const RADIO_RELATED: i64 = 20;
const RADIO_AROUND_FROM: usize = 8;
const RADIO_AROUND_SONGS: i64 = 25;

/// What discovery starts from for one artist: its online id and name, a pick of its online radio
/// (them and artists like them, new on every call) and the artists like them. `None` without the
/// catalog or when the artist is not found online.
pub async fn discover_seed(
    ctx: &Ctx,
    name: &str,
    radio: i64,
    related: i64,
) -> Option<(String, Vec<DzTrack>, Vec<DzArtist>)> {
    let artist = find_artist(ctx, name).await?;
    let dz = catalog(ctx).await.ok()?;
    let (tracks, like) = tokio::join!(
        dz.artist_radio(artist, radio),
        dz.artist_related(artist, related)
    );
    let tracks = tracks.unwrap_or_else(|e| {
        tracing::warn!("discover radio: {e:#}");
        vec![]
    });
    let like = like.unwrap_or_else(|e| {
        tracing::debug!("discover related: {e:#}");
        vec![]
    });
    Some((name.to_owned(), tracks, like))
}

/// Online tracks as songs (library songs where the library has them). Never fails.
pub async fn songs_of(ctx: &Ctx, tracks: &[DzTrack]) -> Vec<Value> {
    songs(ctx, tracks, None).await.unwrap_or_else(|e| {
        tracing::warn!("online songs: {e:?}");
        vec![]
    })
}

/// An online artist as a Subsonic artist.
pub fn artist_of(artist: &DzArtist) -> Value {
    render::artist(artist, None)
}

/// The online ranking of the artist named `name` (most played first, as streaming services
/// show it), library songs where the library already has them. Empty without the catalog, when
/// the artist is not found or Deezer does not answer.
pub async fn artist_top_songs(ctx: &Ctx, name: &str, limit: i64) -> Vec<Value> {
    let Some(artist) = find_artist(ctx, name).await else {
        return vec![];
    };
    let Ok(dz) = catalog(ctx).await else {
        return vec![];
    };
    match dz.artist_top(artist, limit).await {
        Ok(tracks) => songs(ctx, &tracks, None).await.unwrap_or_else(|e| {
            tracing::warn!("online top songs: {e:?}");
            vec![]
        }),
        Err(e) => {
            tracing::warn!("online top songs: {e:#}");
            vec![]
        }
    }
}

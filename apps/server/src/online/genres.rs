//! Genres of online albums (ADR-038): Deezer names them on the album only, which the song
//! that was stored did not carry. A background task asks for them one album at a time, so
//! the listening statistics count online plays in their genre too.

use std::{sync::Arc, time::Duration};

use anyhow::Result;
use rusqlite::{OptionalExtension, params};

use super::{DEEZER, Deezer};
use crate::db::Db;

/// Pause between two albums, so the catalogue is never pressed.
const BETWEEN: Duration = Duration::from_secs(2);
/// Pause once every album is done, or after an error.
const IDLE: Duration = Duration::from_secs(600);
/// An album Deezer refused is asked again this much later (seconds), at most `TRIES` times
/// in all: one broken album never holds the others back.
const RETRY_AFTER: i64 = 3600;
const TRIES: i64 = 3;

/// Asks Deezer the genres of one online album not asked yet and keeps them, even none:
/// the number of albums done (0 when there is none left).
pub async fn fill_online_genres_once(db: &Db, dz: &Deezer) -> Result<usize> {
    let next = db
        .call(|c| {
            Ok(c.prepare_cached(
                "SELECT s.album_id, s.provider_id FROM album_source s
                   LEFT JOIN album_genre_check k ON k.album_id = s.album_id
                  WHERE s.provider = ?1
                    AND (k.album_id IS NULL
                         OR (k.failures BETWEEN 1 AND ?2 - 1 AND k.checked_at <= unixepoch() - ?3))
                  ORDER BY k.album_id IS NOT NULL
                  LIMIT 1",
            )?
            .query_row(params![DEEZER, TRIES, RETRY_AFTER], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })
            .optional()?)
        })
        .await?;
    let Some((album, deezer_id)) = next else {
        return Ok(0);
    };
    // An id that is not a number cannot be asked: marked done like an album without genre.
    let genres: Vec<String> = match deezer_id.parse::<u64>() {
        Ok(id) => match dz.album(id).await {
            Ok(a) => a
                .map(|a| a.genres.data.into_iter().map(|g| g.name).collect())
                .unwrap_or_default(),
            Err(e) => {
                let failed = album.clone();
                db.call(move |c| {
                    c.execute(
                        "INSERT INTO album_genre_check(album_id, checked_at, failures)
                         VALUES (?1, unixepoch(), 1)
                         ON CONFLICT(album_id) DO UPDATE SET
                           checked_at = excluded.checked_at, failures = failures + 1",
                        [&failed],
                    )?;
                    Ok(())
                })
                .await?;
                return Err(e);
            }
        },
        Err(_) => Vec::new(),
    };
    db.call(move |c| {
        let tx = c.transaction()?;
        for name in genres.iter().map(|g| g.trim()).filter(|g| !g.is_empty()) {
            tx.execute(
                "INSERT INTO genre(name) VALUES (?1) ON CONFLICT(name) DO NOTHING",
                [name],
            )?;
            tx.execute(
                "INSERT OR IGNORE INTO album_genre(album_id, genre_id)
                 SELECT ?1, id FROM genre WHERE name = ?2",
                params![album, name],
            )?;
        }
        tx.execute(
            "INSERT OR REPLACE INTO album_genre_check(album_id, checked_at, failures)
             VALUES (?1, unixepoch(), 0)",
            [&album],
        )?;
        tx.commit()?;
        Ok(())
    })
    .await?;
    Ok(1)
}

/// Runs in the background for the server's lifetime.
pub fn start(db: Db, dz: Arc<Deezer>) {
    tokio::spawn(async move {
        loop {
            let pause = match fill_online_genres_once(&db, &dz).await {
                Ok(0) => IDLE,
                Ok(_) => BETWEEN,
                Err(e) => {
                    tracing::warn!("genres of online albums: {e:#}");
                    IDLE
                }
            };
            tokio::time::sleep(pause).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use std::sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    };

    use axum::{Router, extract::Path as P, routing::get};
    use serde_json::json;

    use super::*;

    /// Album 5: Pop and Dance; album 6: no genre; album 7: an error. Counts the requests.
    async fn fake_deezer(asked: Arc<AtomicUsize>) -> Deezer {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let app = Router::new().route(
            "/album/{id}",
            get(move |P(id): P<u64>| {
                asked.fetch_add(1, Ordering::SeqCst);
                async move {
                    axum::Json(if id == 7 {
                        json!({ "error": { "type": "DataException", "message": "broken", "code": 100 } })
                    } else if id == 5 {
                        json!({ "id": 5, "title": "Discovery", "genres": { "data": [{ "name": "Pop" }, { "name": "Dance" }] } })
                    } else {
                        json!({ "id": id, "title": "Quiet", "genres": { "data": [] } })
                    })
                }
            }),
        );
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        Deezer::new(&base).unwrap()
    }

    async fn online_album(db: &Db, id: &str, deezer_id: u64) {
        let id = id.to_owned();
        db.call(move |c| {
            c.execute(
                "INSERT INTO album(id, title, norm_title) VALUES (?1, 'x', 'x')",
                [&id],
            )?;
            c.execute(
                "INSERT INTO album_source(provider, provider_id, album_id) VALUES ('deezer', ?1, ?2)",
                rusqlite::params![deezer_id.to_string(), id],
            )?;
            Ok(())
        })
        .await
        .unwrap();
    }

    async fn genres_of(db: &Db, album: &str) -> Vec<String> {
        let album = album.to_owned();
        db.call(move |c| {
            Ok(c.prepare(
                "SELECT g.name FROM album_genre ag JOIN genre g ON g.id = ag.genre_id
                  WHERE ag.album_id = ?1 ORDER BY g.name",
            )?
            .query_map([&album], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?)
        })
        .await
        .unwrap()
    }

    #[tokio::test]
    async fn an_online_album_gets_its_deezer_genres() {
        let db = Db::memory().unwrap();
        let asked = Arc::new(AtomicUsize::new(0));
        let dz = fake_deezer(asked.clone()).await;
        online_album(&db, "al5", 5).await;
        assert_eq!(fill_online_genres_once(&db, &dz).await.unwrap(), 1);
        assert_eq!(genres_of(&db, "al5").await, ["Dance", "Pop"]);
        assert_eq!(fill_online_genres_once(&db, &dz).await.unwrap(), 0);
        assert_eq!(asked.load(Ordering::SeqCst), 1);
    }

    /// Moves the last try of `album` two hours back.
    async fn later(db: &Db, album: &str) {
        let album = album.to_owned();
        db.call(move |c| {
            c.execute(
                "UPDATE album_genre_check SET checked_at = checked_at - 7200 WHERE album_id = ?1",
                [&album],
            )?;
            Ok(())
        })
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn an_album_deezer_refuses_does_not_hold_the_others_back() {
        let db = Db::memory().unwrap();
        let asked = Arc::new(AtomicUsize::new(0));
        let dz = fake_deezer(asked.clone()).await;
        online_album(&db, "al7", 7).await;
        assert!(fill_online_genres_once(&db, &dz).await.is_err());
        online_album(&db, "al5", 5).await;
        assert_eq!(fill_online_genres_once(&db, &dz).await.unwrap(), 1);
        assert_eq!(genres_of(&db, "al5").await, ["Dance", "Pop"]);
        // Not asked again within the hour.
        assert_eq!(fill_online_genres_once(&db, &dz).await.unwrap(), 0);
        // Two more tries, an hour apart at least, then never again.
        for _ in 0..2 {
            later(&db, "al7").await;
            assert!(fill_online_genres_once(&db, &dz).await.is_err());
        }
        later(&db, "al7").await;
        assert_eq!(fill_online_genres_once(&db, &dz).await.unwrap(), 0);
        assert_eq!(asked.load(Ordering::SeqCst), 4);
    }

    #[tokio::test]
    async fn an_album_without_deezer_genre_is_not_asked_again() {
        let db = Db::memory().unwrap();
        let asked = Arc::new(AtomicUsize::new(0));
        let dz = fake_deezer(asked.clone()).await;
        online_album(&db, "al6", 6).await;
        assert_eq!(fill_online_genres_once(&db, &dz).await.unwrap(), 1);
        assert!(genres_of(&db, "al6").await.is_empty());
        assert_eq!(fill_online_genres_once(&db, &dz).await.unwrap(), 0);
        assert_eq!(asked.load(Ordering::SeqCst), 1);
    }
}

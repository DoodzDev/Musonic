//! Schema migrations: SQL files in `migrations/`, built into the binary and applied in order.
//! `PRAGMA user_version` holds how many are applied. Each runs in its own transaction; a
//! migration is never edited once released, a new one is added instead.

use anyhow::{Context, Result, bail};
use rusqlite::Connection;

/// `(name, sql)`, in order.
pub const MIGRATIONS: &[(&str, &str)] = &[
    (
        "0001_initial",
        include_str!("../../migrations/0001_initial.sql"),
    ),
    (
        "0002_album_cover",
        include_str!("../../migrations/0002_album_cover.sql"),
    ),
    (
        "0003_imports",
        include_str!("../../migrations/0003_imports.sql"),
    ),
    (
        "0004_accounts_admin",
        include_str!("../../migrations/0004_accounts_admin.sql"),
    ),
    (
        "0005_invitation_name",
        include_str!("../../migrations/0005_invitation_name.sql"),
    ),
    (
        "0006_metrics",
        include_str!("../../migrations/0006_metrics.sql"),
    ),
    (
        "0007_playlist_imports",
        include_str!("../../migrations/0007_playlist_imports.sql"),
    ),
    (
        "0008_short_ids",
        include_str!("../../migrations/0008_short_ids.sql"),
    ),
    (
        "0009_podcasts",
        include_str!("../../migrations/0009_podcasts.sql"),
    ),
    (
        "0010_connect",
        include_str!("../../migrations/0010_connect.sql"),
    ),
    (
        "0011_navidrome_short_ids",
        include_str!("../../migrations/0011_navidrome_short_ids.sql"),
    ),
    (
        "0012_scrobbling",
        include_str!("../../migrations/0012_scrobbling.sql"),
    ),
    (
        "0013_extensions",
        include_str!("../../migrations/0013_extensions.sql"),
    ),
    (
        "0014_extension_packages",
        include_str!("../../migrations/0014_extension_packages.sql"),
    ),
    (
        "0015_recent_plays",
        include_str!("../../migrations/0015_recent_plays.sql"),
    ),
    (
        "0016_durable_plays",
        include_str!("../../migrations/0016_durable_plays.sql"),
    ),
    (
        "0017_avatar",
        include_str!("../../migrations/0017_avatar.sql"),
    ),
    (
        "0018_loudness",
        include_str!("../../migrations/0018_loudness.sql"),
    ),
    (
        "0019_shared_playlists",
        include_str!("../../migrations/0019_shared_playlists.sql"),
    ),
];

pub const SCHEMA_VERSION: u32 = MIGRATIONS.len() as u32;

pub fn apply(conn: &mut Connection) -> Result<()> {
    let current: u32 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
    if current > SCHEMA_VERSION {
        bail!(
            "database schema {current} is newer than this server ({SCHEMA_VERSION}): update the server"
        );
    }
    for (i, (name, sql)) in MIGRATIONS.iter().enumerate().skip(current as usize) {
        let tx = conn.transaction()?;
        tx.execute_batch(sql)
            .with_context(|| format!("migration {name}"))?;
        tx.pragma_update(None, "user_version", i as u32 + 1)?;
        tx.commit()?;
        tracing::info!("database migrated to {} ({name})", i + 1);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use rusqlite::params;

    use super::*;
    use crate::{db::Db, ids::shorten};

    fn conn(db: &Db) -> std::sync::MutexGuard<'_, Connection> {
        db.conn.lock().unwrap()
    }

    fn count(c: &Connection, sql: &str) -> i64 {
        c.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    #[tokio::test]
    async fn applies_all_migrations_once() {
        let db = Db::memory().unwrap();
        assert_eq!(db.version().await.unwrap(), SCHEMA_VERSION);
        // Running again changes nothing.
        apply(&mut conn(&db)).unwrap();
        assert_eq!(db.version().await.unwrap(), SCHEMA_VERSION);
    }

    #[test]
    fn refuses_a_newer_schema() {
        let mut c = Connection::open_in_memory().unwrap();
        c.pragma_update(None, "user_version", SCHEMA_VERSION + 1)
            .unwrap();
        assert!(apply(&mut c).is_err());
    }

    fn seed(c: &Connection) {
        c.execute_batch(
            "INSERT INTO library(id, name, path) VALUES (1, 'Music', '/music');
             INSERT INTO user(id, username, password_hash) VALUES ('u1', 'Doodz', 'x');
             INSERT INTO artist(id, name, norm_name) VALUES ('ar1', 'Sigur Rós', 'sigur ros');
             INSERT INTO album(id, title, norm_title, artist_display) VALUES ('al1', 'Takk...', 'takk', 'Sigur Rós');
             INSERT INTO track(id, title, norm_title, artist_display, album_id, duration_ms)
                 VALUES ('t1', 'Hoppípolla', 'hoppipolla', 'Sigur Rós', 'al1', 276000);
             INSERT INTO track_artist(track_id, artist_id) VALUES ('t1', 'ar1');",
        )
        .unwrap();
    }

    #[test]
    fn a_track_keeps_its_likes_when_its_file_goes() {
        let db = Db::memory().unwrap();
        let c = conn(&db);
        seed(&c);
        c.execute_batch(
            "INSERT INTO track_file(id, track_id, library_id, path, size, modified_at, format)
                 VALUES ('f1', 't1', 1, 'Sigur Rós/Takk/03 - Hoppípolla.mp3', 4694815, 0, 'mp3');
             INSERT INTO track_source(provider, provider_id, track_id) VALUES ('deezer', '3153429', 't1');
             INSERT INTO annotation(user_id, item_type, item_id, starred_at) VALUES ('u1', 'track', 't1', 1);",
        )
        .unwrap();
        c.execute("DELETE FROM track_file WHERE id = 'f1'", [])
            .unwrap();
        assert_eq!(
            count(&c, "SELECT count(*) FROM annotation"),
            1,
            "like kept without a file"
        );
        assert_eq!(
            count(&c, "SELECT count(*) FROM track_source"),
            1,
            "still playable online"
        );
        c.execute("DELETE FROM track WHERE id = 't1'", []).unwrap();
        assert_eq!(
            count(&c, "SELECT count(*) FROM annotation"),
            0,
            "like gone with its track"
        );
        assert_eq!(count(&c, "SELECT count(*) FROM track_source"), 0);
    }

    #[test]
    fn deleting_a_user_deletes_their_data() {
        let db = Db::memory().unwrap();
        let c = conn(&db);
        seed(&c);
        c.execute_batch(
            "INSERT INTO playlist(id, owner_id, name) VALUES ('p1', 'u1', 'Mix');
             INSERT INTO playlist_track(playlist_id, position, track_id) VALUES ('p1', 0, 't1');
             INSERT INTO api_key(id, user_id, name, key_hash) VALUES ('k1', 'u1', 'Pixel', 'h');
             INSERT INTO annotation(user_id, item_type, item_id, play_count) VALUES ('u1', 'album', 'al1', 3);",
        )
        .unwrap();
        c.execute("DELETE FROM user WHERE id = 'u1'", []).unwrap();
        for table in ["playlist", "playlist_track", "api_key", "annotation"] {
            assert_eq!(
                count(&c, &format!("SELECT count(*) FROM {table}")),
                0,
                "{table}"
            );
        }
        assert_eq!(
            count(&c, "SELECT count(*) FROM track"),
            1,
            "the library stays"
        );
    }

    #[test]
    fn rejects_bad_values() {
        let db = Db::memory().unwrap();
        let c = conn(&db);
        seed(&c);
        let bad = [
            "INSERT INTO annotation(user_id, item_type, item_id) VALUES ('u1', 'song', 't1')",
            "INSERT INTO annotation(user_id, item_type, item_id, rating) VALUES ('u1', 'track', 't1', 9)",
            "INSERT INTO track_file(id, track_id, library_id, path, size, modified_at, format) VALUES ('f', 'nope', 1, 'a', 1, 0, 'mp3')",
            "INSERT INTO user(id, username, password_hash) VALUES ('u2', 'doodz', 'y')",
            "INSERT INTO track(id, title, norm_title, duration_ms) VALUES ('t2', 'x', 'x', 'long')",
        ];
        for sql in bad {
            assert!(c.execute(sql, []).is_err(), "accepted: {sql}");
        }
    }

    #[test]
    fn search_ignores_accents_and_follows_edits() {
        let db = Db::memory().unwrap();
        let c = conn(&db);
        seed(&c);
        let find = |q: &str| -> Vec<String> {
            let mut st = c
                .prepare("SELECT t.id FROM track_fts f JOIN track t ON t.rowid = f.rowid WHERE track_fts MATCH ?1")
                .unwrap();
            st.query_map(params![q], |r| r.get(0))
                .unwrap()
                .map(Result::unwrap)
                .collect()
        };
        assert_eq!(find("hoppipolla"), ["t1"]);
        assert_eq!(find("sigur ros"), ["t1"]);
        c.execute("UPDATE track SET title = 'Glósóli' WHERE id = 't1'", [])
            .unwrap();
        assert!(find("hoppipolla").is_empty());
        assert_eq!(find("glosoli"), ["t1"]);
        c.execute("DELETE FROM track WHERE id = 't1'", []).unwrap();
        assert!(find("glosoli").is_empty());
        c.execute(
            "INSERT INTO track_fts(track_fts) VALUES ('integrity-check')",
            [],
        )
        .unwrap();
        let mut st = c
            .prepare("SELECT rowid FROM album_fts WHERE album_fts MATCH 'takk'")
            .unwrap();
        assert_eq!(st.query_map([], |r| r.get::<_, i64>(0)).unwrap().count(), 1);
    }

    #[tokio::test]
    async fn short_ids_keep_every_link_and_a_copy_of_the_old_base() {
        const AR: &str = "0c3c5e47-6f22-5dfe-ab18-9987368e4dac";
        const AL: &str = "debee2e6-23ec-565c-8a48-8c8d3c4dc5cb";
        const T: &str = "5220a049-bd94-47ae-8d35-2ca090cfb168";
        const F: &str = "2497d93f-160d-5ac6-b55e-b739c9f466e2";
        const P: &str = "7b0c1d2e-3f40-4a5b-8c6d-7e8f90a1b2c3";
        const U: &str = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
        // Kept by an import from Navidrome.
        const ND: &str = "4xDzN7lF2pq1Hc0Ab9Zk3s";
        let dir = crate::testing::temp_dir("short-ids");
        let path = dir.join("musonic.db");
        {
            // A base as version 1.0.2 left it (schema 7), with UUIDs everywhere.
            let mut c = Connection::open(&path).unwrap();
            for (_, sql) in &MIGRATIONS[..7] {
                c.execute_batch(sql).unwrap();
            }
            c.pragma_update(None, "user_version", 7).unwrap();
            let tx = c.transaction().unwrap();
            tx.execute_batch(&format!(
                "INSERT INTO library(id, name, path) VALUES (1, 'Music', '/music');
                 INSERT INTO user(id, username, password_hash) VALUES ('{U}', 'Doodz', 'x');
                 INSERT INTO folder(id, library_id, path) VALUES ('{F}', 1, 'Sigur Rós');
                 INSERT INTO artist(id, name, norm_name) VALUES ('{AR}', 'Sigur Rós', 'sigur ros');
                 INSERT INTO album(id, title, norm_title, artist_display) VALUES ('{AL}', 'Takk...', 'takk', 'Sigur Rós');
                 INSERT INTO album_artist(album_id, artist_id) VALUES ('{AL}', '{AR}');
                 INSERT INTO track(id, title, norm_title, artist_display, album_id, duration_ms)
                     VALUES ('{T}', 'Hoppípolla', 'hoppipolla', 'Sigur Rós', '{AL}', 276000);
                 INSERT INTO track_artist(track_id, artist_id) VALUES ('{T}', '{AR}');
                 INSERT INTO track(id, title, norm_title, artist_display, album_id, duration_ms)
                     VALUES ('{ND}', 'Glósóli', 'glosoli', 'Sigur Rós', '{AL}', 368000);
                 INSERT INTO track_file(id, track_id, library_id, folder_id, path, size, modified_at, format)
                     VALUES ('file-1', '{T}', 1, '{F}', 'Sigur Rós/03.mp3', 1, 0, 'mp3');
                 INSERT INTO annotation(user_id, item_type, item_id, starred_at) VALUES
                     ('{U}', 'track', '{T}', 1), ('{U}', 'album', '{AL}', 1),
                     ('{U}', 'artist', '{AR}', 1), ('{U}', 'track', 'dz-track-1001', 1);
                 INSERT INTO scrobble(user_id, track_id, played_at) VALUES ('{U}', '{T}', 1);
                 INSERT INTO playlist(id, owner_id, name) VALUES ('{P}', '{U}', 'Mix');
                 INSERT INTO playlist_track(playlist_id, position, track_id) VALUES ('{P}', 0, '{T}');
                 INSERT INTO play_queue(user_id) VALUES ('{U}');
                 INSERT INTO play_queue_item(user_id, position, track_id) VALUES ('{U}', 0, '{T}');"
            ))
            .unwrap();
            tx.commit().unwrap();
        }
        let db = Db::open(&path).unwrap();
        let c = conn(&db);
        let one = |sql: &str| -> String { c.query_row(sql, [], |r| r.get(0)).unwrap() };
        let (ar, al, t) = (shorten(AR), shorten(AL), shorten(T));
        assert_eq!(one("SELECT id FROM artist"), ar);
        assert_eq!(one("SELECT id FROM album"), al);
        assert_eq!(one("SELECT id FROM track WHERE title = 'Hoppípolla'"), t);
        assert_eq!(
            one("SELECT id FROM track WHERE title = 'Glósóli'"),
            "4xDzN7lF2pq"
        );
        assert_eq!(one("SELECT album_id FROM track"), al);
        assert_eq!(one("SELECT id FROM folder"), shorten(F));
        assert_eq!(one("SELECT folder_id FROM track_file"), shorten(F));
        assert_eq!(
            one("SELECT id FROM track_file"),
            "file-1",
            "not shown, kept"
        );
        assert_eq!(one("SELECT id FROM playlist"), shorten(P));
        assert_eq!(one("SELECT track_id FROM playlist_track"), t);
        assert_eq!(one("SELECT track_id FROM play_queue_item"), t);
        assert_eq!(one("SELECT track_id FROM scrobble"), t);
        assert_eq!(one("SELECT id FROM user"), U, "accounts keep their UUIDs");
        let liked: Vec<String> = c
            .prepare("SELECT item_id FROM annotation ORDER BY item_type, item_id")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert_eq!(
            liked,
            [
                al.to_string(),
                ar.to_string(),
                t.to_string(),
                "dz-track-1001".into()
            ]
        );
        assert_eq!(
            count(&c, "SELECT count(*) FROM pragma_foreign_key_check"),
            0,
            "every link still points somewhere"
        );
        c.execute(
            "INSERT INTO track_fts(track_fts) VALUES ('integrity-check')",
            [],
        )
        .unwrap();
        let old = Connection::open(dir.join("musonic.db.before-schema-8")).unwrap();
        let kept: String = old
            .query_row(
                "SELECT id FROM track WHERE title = 'Hoppípolla'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(kept, T, "the copy is the base as it was");
        drop(c);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn two_backups_at_once_both_succeed() {
        let dir = crate::testing::temp_dir("backups-at-once");
        let db = Db::open(&dir.join("musonic.db")).unwrap();
        let to = dir.join("backups");
        let all = tokio::join!(
            db.daily_backup(&to, 2),
            db.daily_backup(&to, 2),
            db.daily_backup(&to, 2)
        );
        assert!(all.0.is_ok() && all.1.is_ok() && all.2.is_ok(), "{all:?}");
        crate::db::check_file(&all.0.unwrap()).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[tokio::test]
    async fn a_failure_inside_a_call_does_not_close_the_database() {
        let db = Db::memory().unwrap();
        let count = "SELECT count(*) FROM user";
        let failed = db
            .call(|c| -> Result<()> {
                let tx = c.transaction()?;
                tx.execute(
                    "INSERT INTO user(id, username, password_hash) VALUES ('u', 'u', 'x')",
                    [],
                )?;
                panic!("in the middle of a change");
            })
            .await;
        assert!(failed.is_err());
        let n: i64 = db
            .call(move |c| Ok(c.query_row(count, [], |r| r.get(0))?))
            .await
            .expect("still open");
        assert_eq!(n, 0, "the change was undone");
    }

    #[tokio::test]
    async fn daily_backups_are_complete_and_rotated() {
        let db = Db::memory().unwrap();
        db.call(|c| {
            c.execute("INSERT INTO property(key, value) VALUES ('k', 'v')", [])?;
            Ok(())
        })
        .await
        .unwrap();
        let dir = crate::testing::temp_dir("backups");
        for old in [
            "musonic-2026-01-01.db",
            "musonic-2026-01-02.db",
            "notes.txt",
        ] {
            std::fs::write(dir.join(old), "x").unwrap();
        }
        let path = db.daily_backup(&dir, 2).await.unwrap();
        let copy = Connection::open(&path).unwrap();
        let v: String = copy
            .query_row("SELECT value FROM property WHERE key = 'k'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(v, "v");
        let mut left: Vec<String> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        left.sort();
        assert_eq!(left.len(), 3, "{left:?}");
        assert!(left.contains(&"musonic-2026-01-02.db".to_owned()));
        assert!(
            left.contains(&"notes.txt".to_owned()),
            "other files are left alone"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn a_backup_by_hand_replaces_none_and_counts_for_its_day() {
        let db = Db::memory().unwrap();
        let dir = crate::testing::temp_dir("backups-by-hand");
        for old in [
            "musonic-2026-01-01.db",
            "musonic-2026-01-02-101500.db",
            "musonic-2026-01-02.db",
        ] {
            std::fs::write(dir.join(old), "x").unwrap();
        }
        let first = db.manual_backup(&dir, 2).await.unwrap();
        assert_eq!(first, Db::todays_backup(&dir).unwrap());
        std::fs::write(&first, "the good one").unwrap();
        let second = db.manual_backup(&dir, 2).await.unwrap();
        assert_ne!(first, second);
        assert_eq!(std::fs::read(&first).unwrap(), b"the good one");
        let count = std::fs::read_dir(&dir).unwrap().count();
        assert_eq!(count, 4, "two days kept, with two copies each");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn a_backup_is_checked_and_restored() {
        let dir = crate::testing::temp_dir("restore");
        let live = dir.join("musonic.db");
        let set = |db: &Db, v: &'static str| {
            let db = db.clone();
            async move {
                db.call(move |c| {
                    c.execute(
                        "INSERT OR REPLACE INTO property(key, value) VALUES ('k', ?1)",
                        [v],
                    )?;
                    Ok(())
                })
                .await
                .unwrap();
            }
        };
        let db = Db::open(&live).unwrap();
        set(&db, "then").await;
        let backup = db.daily_backup(&dir.join("backups"), 3).await.unwrap();
        set(&db, "now").await;
        drop(db);

        let saved = super::super::restore(&backup, &live).unwrap().unwrap();
        let read = |p: &std::path::Path| -> String {
            Connection::open(p)
                .unwrap()
                .query_row("SELECT value FROM property WHERE key = 'k'", [], |r| {
                    r.get(0)
                })
                .unwrap()
        };
        assert_eq!(read(&live), "then", "the backup is in place");
        assert_eq!(
            read(&saved),
            "now",
            "the database replaced is kept, last writes included"
        );
        assert!(backup.is_file(), "the backup is left as it is");

        // Not a database, or a damaged one: refused, nothing touched.
        let bad = dir.join("musonic-bad.db");
        std::fs::write(&bad, vec![7u8; 8192]).unwrap();
        assert!(super::super::check_file(&bad).is_err());
        assert!(super::super::restore(&bad, &live).is_err());
        assert_eq!(read(&live), "then");
        assert!(super::super::check_file(&dir.join("missing.db")).is_err());
        assert!(!dir.join("missing.db").exists(), "never created");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn navidrome_ids_kept_by_a_recent_import_become_short() {
        const U: &str = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
        // Written as they were by an import from Navidrome with server 1.0.3 to 1.2.1.
        const ND: &str = "4xDzN7lF2pq1Hc0Ab9Zk3s";
        const NDP: &str = "R0adTr1p4cY8nLs3fJ6dHe";
        let dir = crate::testing::temp_dir("navidrome-short-ids");
        let path = dir.join("musonic.db");
        {
            let mut c = Connection::open(&path).unwrap();
            // 0008 calls it; the server registers it when it opens a base.
            c.create_scalar_function(
                "musonic_short_id",
                1,
                rusqlite::functions::FunctionFlags::SQLITE_UTF8,
                |ctx| {
                    Ok(ctx
                        .get::<Option<String>>(0)?
                        .map(|id| shorten(&id).into_owned()))
                },
            )
            .unwrap();
            for (_, sql) in &MIGRATIONS[..10] {
                c.execute_batch(sql).unwrap();
            }
            c.pragma_update(None, "user_version", 10).unwrap();
            let tx = c.transaction().unwrap();
            tx.execute_batch(&format!(
                "INSERT INTO library(id, name, path) VALUES (1, 'Music', '/music');
                 INSERT INTO user(id, username, password_hash) VALUES ('{U}', 'Doodz', 'x');
                 INSERT INTO album(id, title, norm_title, artist_display) VALUES ('alShort0001', 'Takk...', 'takk', 'Sigur Rós');
                 INSERT INTO track(id, title, norm_title, artist_display, album_id, duration_ms) VALUES
                     ('{ND}', 'Glósóli', 'glosoli', 'Sigur Rós', 'alShort0001', 368000),
                     ('tkShort0001', 'Takk', 'takk', 'Sigur Rós', 'alShort0001', 110000);
                 INSERT INTO annotation(user_id, item_type, item_id, starred_at) VALUES
                     ('{U}', 'track', '{ND}', 1), ('{U}', 'album', 'alShort0001', 1);
                 INSERT INTO scrobble(user_id, track_id, played_at) VALUES ('{U}', '{ND}', 1);
                 INSERT INTO playlist(id, owner_id, name) VALUES ('{NDP}', '{U}', 'Road trip');
                 INSERT INTO playlist_track(playlist_id, position, track_id) VALUES
                     ('{NDP}', 0, '{ND}'), ('{NDP}', 1, 'tkShort0001');
                 INSERT INTO play_queue(user_id) VALUES ('{U}');
                 INSERT INTO play_queue_item(user_id, position, track_id) VALUES ('{U}', 0, '{ND}');"
            ))
            .unwrap();
            tx.commit().unwrap();
        }
        let db = Db::open(&path).unwrap();
        let c = conn(&db);
        let one = |sql: &str| -> String { c.query_row(sql, [], |r| r.get(0)).unwrap() };
        let (t, p) = (shorten(ND), shorten(NDP));
        assert_eq!(one("SELECT id FROM track WHERE title = 'Glósóli'"), t);
        assert_eq!(
            one("SELECT id FROM track WHERE title = 'Takk'"),
            "tkShort0001",
            "short ids stay"
        );
        assert_eq!(one("SELECT id FROM playlist"), p);
        assert_eq!(
            one("SELECT track_id FROM playlist_track WHERE position = 0"),
            t
        );
        assert_eq!(
            one("SELECT playlist_id FROM playlist_track WHERE position = 1"),
            p
        );
        assert_eq!(one("SELECT track_id FROM play_queue_item"), t);
        assert_eq!(one("SELECT track_id FROM scrobble"), t);
        assert_eq!(
            one("SELECT item_id FROM annotation WHERE item_type = 'track'"),
            t
        );
        assert_eq!(
            one("SELECT item_id FROM annotation WHERE item_type = 'album'"),
            "alShort0001"
        );
        assert_eq!(
            count(&c, "SELECT count(*) FROM pragma_foreign_key_check"),
            0
        );
    }

    /// What a play keeps of a deleted song: id, title, artists, album, duration, year, genres.
    type Snapshot = (Option<String>, String, String, String, i64, i64, String);

    #[test]
    fn durable_plays_survive_track_deletion() {
        let db = Db::memory().unwrap();
        let c = conn(&db);
        c.execute_batch(
            "INSERT INTO user(id, username, password_hash) VALUES ('u1', 'Doodz', 'x');
             INSERT INTO artist(id, name, norm_name) VALUES ('dp', 'Daft Punk', 'daft punk'), ('pw', 'Pharrell Williams', 'pharrell williams');
             INSERT INTO album(id, title, norm_title, artist_display, year) VALUES ('ram', 'Random Access Memories', 'ram', 'Daft Punk', 2013);
             INSERT INTO track(id, title, norm_title, artist_display, album_id, duration_ms)
                 VALUES ('gl', 'Get Lucky', 'get lucky', 'Daft Punk', 'ram', 369000);
             INSERT INTO track_artist(track_id, artist_id, position) VALUES ('gl', 'pw', 1), ('gl', 'dp', 0);
             INSERT INTO track_artist(track_id, artist_id, role) VALUES ('gl', 'pw', 'producer');
             INSERT INTO genre(id, name) VALUES (1, 'Electro');
             INSERT INTO track_genre(track_id, genre_id) VALUES ('gl', 1);
             INSERT INTO scrobble(user_id, track_id, played_at, client) VALUES ('u1', 'gl', 10, 'web'), ('u1', 'gl', 20, 'app');
             DELETE FROM track WHERE id = 'gl';",
        )
        .unwrap();
        assert_eq!(count(&c, "SELECT count(*) FROM scrobble"), 2);
        let row: Snapshot = c
            .query_row(
                "SELECT track_id, title, artists, album, duration_ms, year, genres FROM scrobble WHERE played_at = 10",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?)),
            )
            .unwrap();
        assert_eq!(
            row,
            (
                None,
                "Get Lucky".into(),
                "Daft Punk|Pharrell Williams".into(),
                "Random Access Memories".into(),
                369000,
                2013,
                "Electro".into()
            )
        );
    }

    /// id, user, track, played at, client.
    type PlayRow = (i64, String, Option<String>, i64, Option<String>);

    #[test]
    fn migration_16_keeps_existing_plays() {
        let mut c = Connection::open_in_memory().unwrap();
        c.pragma_update(None, "foreign_keys", true).unwrap();
        c.create_scalar_function(
            "musonic_short_id",
            1,
            rusqlite::functions::FunctionFlags::SQLITE_UTF8,
            |ctx| {
                Ok(ctx
                    .get::<Option<String>>(0)?
                    .map(|id| shorten(&id).into_owned()))
            },
        )
        .unwrap();
        for (_, sql) in &MIGRATIONS[..15] {
            c.execute_batch(sql).unwrap();
        }
        c.pragma_update(None, "user_version", 15).unwrap();
        seed(&c);
        c.execute_batch(
            "INSERT INTO scrobble(id, user_id, track_id, played_at, client) VALUES (7, 'u1', 't1', 1000, 'web'), (9, 'u1', 't1', 2000, NULL);",
        )
        .unwrap();
        // A play of a song gone while foreign keys were off (an old import): it must not
        // stop the migration, it stays without its song.
        c.pragma_update(None, "foreign_keys", false).unwrap();
        c.execute_batch(
            "INSERT INTO scrobble(id, user_id, track_id, played_at) VALUES (11, 'u1', 'gone', 3000);",
        )
        .unwrap();
        c.pragma_update(None, "foreign_keys", true).unwrap();
        apply(&mut c).unwrap();
        let rows: Vec<PlayRow> = c
            .prepare("SELECT id, user_id, track_id, played_at, client FROM scrobble ORDER BY id")
            .unwrap()
            .query_map([], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            rows,
            vec![
                (7, "u1".into(), Some("t1".into()), 1000, Some("web".into())),
                (9, "u1".into(), Some("t1".into()), 2000, None),
                (11, "u1".into(), None, 3000, None)
            ]
        );
        assert_eq!(
            count(&c, "SELECT count(*) FROM pragma_foreign_key_check"),
            0
        );
    }
}

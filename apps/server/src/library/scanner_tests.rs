//! Scanner tests on real files: small WAV files written and tagged in a temporary folder.

use std::{path::PathBuf, time::Duration};

use rusqlite::Connection;

use super::*;
use crate::testing::{SONG, Song, write_song};

struct Lib {
    root: PathBuf,
    db: Db,
    scanner: Scanner,
}

impl Lib {
    async fn new(name: &str) -> Self {
        let root = std::env::temp_dir().join(format!("musonic-scan-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let db = Db::memory().unwrap();
        let scanner = Scanner::new(db.clone(), root.clone()).await.unwrap();
        Self { root, db, scanner }
    }

    async fn q<T: rusqlite::types::FromSql + Send + 'static>(&self, sql: &'static str) -> T {
        self.db
            .call(move |c: &mut Connection| Ok(c.query_row(sql, [], |r| r.get(0))?))
            .await
            .unwrap()
    }

    async fn exec(&self, sql: &'static str) {
        self.db
            .call(move |c| Ok(c.execute_batch(sql)?))
            .await
            .unwrap();
    }
}

impl Drop for Lib {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

#[tokio::test]
async fn scans_tracks_albums_artists_and_genres() {
    let lib = Lib::new("basic").await;
    write_song(
        &lib.root,
        "Sigur Rós/Takk/03 - Hoppípolla.wav",
        &Song {
            cover: true,
            ..SONG
        },
    );
    write_song(
        &lib.root,
        "Sigur Rós/Takk/04 - Með blóðnasir.wav",
        &Song {
            title: "Með blóðnasir",
            track: 4,
            ..SONG
        },
    );
    write_song(
        &lib.root,
        "Daft Punk/RAM/08 - Get Lucky.wav",
        &Song {
            title: "Get Lucky",
            artist: "Daft Punk feat. Pharrell Williams",
            album: "Random Access Memories",
            track: 8,
            genre: "Electro; Disco",
            ..SONG
        },
    );
    std::fs::write(lib.root.join("Daft Punk/RAM/cover.jpg"), b"jpg").unwrap();

    let stats = lib.scanner.scan(false).await.unwrap();
    assert!(stats.errors.is_empty(), "{:?}", stats.errors);
    assert_eq!(
        (stats.files, stats.files_read, stats.tracks_added),
        (3, 3, 3)
    );
    assert_eq!(lib.q::<i64>("SELECT count(*) FROM track").await, 3);
    assert_eq!(lib.q::<i64>("SELECT count(*) FROM album").await, 2);
    assert_eq!(
        lib.q::<i64>("SELECT count(*) FROM artist").await,
        3,
        "Sigur Rós, Daft Punk, Pharrell"
    );
    assert_eq!(lib.q::<i64>("SELECT count(*) FROM genre").await, 3);
    assert_eq!(
        lib.q::<String>("SELECT artist_display FROM track WHERE title = 'Get Lucky'")
            .await,
        "Daft Punk • Pharrell Williams"
    );
    assert_eq!(
        lib.q::<String>("SELECT artist_display FROM album WHERE title = 'Random Access Memories'")
            .await,
        "Daft Punk",
        "without an album artist tag, the main artist"
    );
    assert_eq!(
        lib.q::<i64>("SELECT year FROM album WHERE title = 'Takk...'")
            .await,
        2005
    );
    assert_eq!(
        lib.q::<String>("SELECT cover_ref FROM album WHERE title = 'Random Access Memories'")
            .await,
        "file:Daft Punk/RAM/cover.jpg"
    );
    assert!(
        lib.q::<String>("SELECT cover_ref FROM album WHERE title = 'Takk...'")
            .await
            .starts_with("embedded:")
    );
    assert_eq!(
        lib.q::<i64>("SELECT count(*) FROM folder").await,
        5,
        "root, 2 artists, 2 albums"
    );
}

#[tokio::test]
async fn rescans_only_what_changed() {
    let lib = Lib::new("incremental").await;
    write_song(
        &lib.root,
        "A/One/01 - a.wav",
        &Song {
            title: "a",
            track: 1,
            ..SONG
        },
    );
    write_song(
        &lib.root,
        "B/Two/01 - b.wav",
        &Song {
            title: "b",
            album: "Two",
            track: 1,
            ..SONG
        },
    );
    lib.scanner.scan(false).await.unwrap();

    let again = lib.scanner.scan(false).await.unwrap();
    assert_eq!(
        (again.folders_changed, again.files_read),
        (0, 0),
        "nothing changed"
    );

    // Retag one file (another modification time) in folder B only.
    tokio::time::sleep(Duration::from_millis(1100)).await;
    write_song(
        &lib.root,
        "B/Two/01 - b.wav",
        &Song {
            title: "b (edit)",
            album: "Two",
            track: 1,
            ..SONG
        },
    );
    let after = lib.scanner.scan(false).await.unwrap();
    assert_eq!(
        (after.folders_changed, after.files_read, after.tracks_added),
        (1, 1, 0)
    );
    assert_eq!(
        lib.q::<i64>("SELECT count(*) FROM track WHERE title = 'b (edit)'")
            .await,
        1
    );

    let full = lib.scanner.scan(true).await.unwrap();
    assert_eq!(full.files_read, 2, "a full scan reads everything");
}

/// Sets a file's last change to `secs` seconds and `nanos` nanoseconds after 1970.
fn set_modified(path: &std::path::Path, secs: u64, nanos: u32) {
    let at = std::time::UNIX_EPOCH + Duration::new(secs, nanos);
    std::fs::File::options()
        .write(true)
        .open(path)
        .unwrap()
        .set_modified(at)
        .unwrap();
}

#[tokio::test]
async fn a_file_replaced_within_the_same_second_is_read_again() {
    let lib = Lib::new("same-second").await;
    let rel = "A/One/01 - a.wav";
    let song = |title| Song {
        title,
        track: 1,
        ..SONG
    };
    write_song(&lib.root, rel, &song("aaaa"));
    set_modified(&lib.root.join(rel), 1_800_000_000, 100_000_000);
    lib.scanner.scan(false).await.unwrap();

    // Another file of the same size, changed in the same second.
    write_song(&lib.root, rel, &song("bbbb"));
    set_modified(&lib.root.join(rel), 1_800_000_000, 600_000_000);
    let after = lib.scanner.scan(false).await.unwrap();
    assert_eq!((after.folders_changed, after.files_read), (1, 1));
    assert_eq!(
        lib.q::<i64>("SELECT count(*) FROM track WHERE title = 'bbbb'")
            .await,
        1
    );
}

#[tokio::test]
async fn dates_kept_in_seconds_are_not_read_again() {
    let lib = Lib::new("seconds").await;
    write_song(&lib.root, "A/One/01 - a.wav", &SONG);
    set_modified(
        &lib.root.join("A/One/01 - a.wav"),
        1_800_000_000,
        250_000_000,
    );
    lib.scanner.scan(false).await.unwrap();
    // As an older server left them: dates in seconds, folders hashed from them.
    lib.exec("UPDATE track_file SET modified_at = modified_at / 1000000000; UPDATE folder SET hash = 'old'")
        .await;

    let after = lib.scanner.scan(false).await.unwrap();
    assert!(after.folders_changed > 0, "every folder looked into once");
    assert_eq!(after.files_read, 0, "no file read again");
    assert_eq!(
        lib.q::<i64>("SELECT modified_at FROM track_file").await,
        1_800_000_000_250_000_000,
        "rewritten in nanoseconds"
    );
    let again = lib.scanner.scan(false).await.unwrap();
    assert_eq!((again.folders_changed, again.files_read), (0, 0));
}

#[tokio::test]
async fn a_moved_file_keeps_its_track_and_likes() {
    let lib = Lib::new("move").await;
    write_song(&lib.root, "Old/03 - Hoppípolla.wav", &SONG);
    lib.scanner.scan(false).await.unwrap();
    let id: String = lib.q("SELECT id FROM track").await;
    lib.exec("INSERT INTO user(id, username, password_hash) VALUES ('u', 'u', 'x')")
        .await;
    lib.db
        .call({
            let id = id.clone();
            move |c| Ok(c.execute("INSERT INTO annotation(user_id, item_type, item_id, starred_at) VALUES ('u', 'track', ?1, 1)", [id])?)
        })
        .await
        .unwrap();

    std::fs::create_dir_all(lib.root.join("New")).unwrap();
    std::fs::rename(
        lib.root.join("Old/03 - Hoppípolla.wav"),
        lib.root.join("New/03 - Hoppípolla.wav"),
    )
    .unwrap();
    let stats = lib.scanner.scan(false).await.unwrap();
    assert_eq!(stats.tracks_added, 0);
    assert_eq!(
        lib.q::<String>("SELECT id FROM track").await,
        id,
        "same canonical id"
    );
    assert_eq!(
        lib.q::<String>("SELECT path FROM track_file").await,
        "New/03 - Hoppípolla.wav"
    );
    assert_eq!(
        lib.q::<i64>("SELECT count(*) FROM track_file").await,
        1,
        "old copy cleaned up"
    );
    assert_eq!(
        lib.q::<i64>("SELECT count(*) FROM annotation").await,
        1,
        "like kept"
    );
}

#[tokio::test]
async fn a_deleted_file_is_marked_missing_and_its_track_kept() {
    let lib = Lib::new("delete").await;
    write_song(
        &lib.root,
        "A/01 - a.wav",
        &Song {
            title: "a",
            track: 1,
            ..SONG
        },
    );
    write_song(
        &lib.root,
        "A/02 - b.wav",
        &Song {
            title: "b",
            track: 2,
            ..SONG
        },
    );
    lib.scanner.scan(false).await.unwrap();
    std::fs::remove_file(lib.root.join("A/02 - b.wav")).unwrap();
    let stats = lib.scanner.scan(false).await.unwrap();
    assert_eq!(stats.files_missing, 1);
    assert_eq!(
        lib.q::<i64>("SELECT count(*) FROM track_file WHERE missing = 1")
            .await,
        1
    );
    assert_eq!(
        lib.q::<i64>("SELECT count(*) FROM track").await,
        2,
        "the track stays (likes, playlists)"
    );

    // The whole folder goes: everything in it is missing, nothing is deleted (a full scan, as
    // an empty music folder is first taken for a disk not mounted).
    std::fs::remove_dir_all(lib.root.join("A")).unwrap();
    lib.scanner.scan(true).await.unwrap();
    assert_eq!(
        lib.q::<i64>("SELECT count(*) FROM track_file WHERE missing = 0")
            .await,
        0
    );
    assert_eq!(
        lib.q::<i64>("SELECT count(*) FROM folder WHERE missing = 1")
            .await,
        1
    );
}

#[tokio::test]
async fn an_imported_file_joins_the_track_first_seen_online() {
    let lib = Lib::new("import").await;
    // A track known only from an online catalog, already liked.
    lib.exec(
        "INSERT INTO track(id, title, norm_title, norm_artists, artist_display, duration_ms, isrc)
             VALUES ('online-1', 'Hoppípolla', 'hoppipolla', 'sigur ros', 'Sigur Rós', 270000, 'GBKEE0500003');
         INSERT INTO track_source(provider, provider_id, track_id) VALUES ('deezer', '3153429', 'online-1');",
    )
    .await;
    write_song(
        &lib.root,
        "Sigur Rós/Takk/03 - Hoppípolla.wav",
        &Song {
            isrc: Some("GBKEE0500003"),
            ..SONG
        },
    );
    let stats = lib.scanner.scan(false).await.unwrap();
    assert_eq!(stats.tracks_added, 0, "no duplicate");
    assert_eq!(
        lib.q::<String>("SELECT track_id FROM track_file").await,
        "online-1"
    );
    assert_eq!(
        lib.q::<i64>("SELECT count(*) FROM track_source").await,
        1,
        "still known online"
    );
}

#[tokio::test]
async fn reads_sidecar_lyrics() {
    let lib = Lib::new("lyrics").await;
    write_song(
        &lib.root,
        "A/01 - a.wav",
        &Song {
            title: "a",
            track: 1,
            ..SONG
        },
    );
    std::fs::write(
        lib.root.join("A/01 - a.lrc"),
        "[00:01.00]Hello\n[00:02.50]World\n",
    )
    .unwrap();
    lib.scanner.scan(false).await.unwrap();
    assert_eq!(lib.q::<String>("SELECT source FROM lyrics").await, "file");
    assert_eq!(lib.q::<i64>("SELECT synced FROM lyrics").await, 1);
}

/// A link to a parent folder (or two links pointing at each other) used to make the walk endless.
#[cfg(unix)]
#[test]
fn walk_skips_symlink_loops() {
    let root = crate::testing::temp_dir("scan-loop");
    let a = root.join("a");
    let b = root.join("b");
    std::fs::create_dir_all(a.join("sub")).unwrap();
    std::fs::create_dir_all(&b).unwrap();
    std::os::unix::fs::symlink(&root, a.join("sub").join("up")).unwrap();
    std::os::unix::fs::symlink(&b, a.join("to-b")).unwrap();
    std::os::unix::fs::symlink(&a, b.join("to-a")).unwrap();
    let mut errors = Vec::new();
    let folders = walk(&root, &mut errors, &mut Vec::new());
    // root, a, a/sub, a/to-b (= b), b, b/to-a (= a, then its own sub and to-b loop back).
    assert!(
        folders.len() < 20,
        "walk did not stop: {} folders",
        folders.len()
    );
    assert!(
        errors.iter().any(|e| e.contains("parent folders")),
        "{errors:?}"
    );
}

/// Volume normalization (#27): a full scan keeps what was measured, a changed file is measured
/// again, tags win.
#[tokio::test]
async fn volume_is_measured_once_and_kept() {
    if std::process::Command::new("ffmpeg")
        .arg("-version")
        .output()
        .is_err()
    {
        return;
    }
    let lib = Lib::new("loudness").await;
    let tone = |rel: &str, volume: &str, tag: Option<&str>| {
        let path = lib.root.join(rel);
        let mut cmd = std::process::Command::new("ffmpeg");
        cmd.args(["-v", "error", "-y", "-f", "lavfi", "-i"])
            .arg("sine=frequency=1000:duration=3:sample_rate=44100")
            .args(["-af", &format!("volume={volume}")])
            .args(["-metadata", "album=Tones", "-metadata", "artist=Test"]);
        if let Some(t) = tag {
            cmd.args(["-metadata", t]);
        }
        assert!(cmd.arg(&path).status().unwrap().success());
    };
    tone("loud.flac", "0dB", None);
    tone("soft.flac", "-20dB", None);
    tone("tagged.flac", "0dB", Some("REPLAYGAIN_TRACK_GAIN=-4.50 dB"));
    tone("opus.opus", "0dB", Some("R128_TRACK_GAIN=-1280"));
    lib.scanner.scan(false).await.unwrap();
    super::super::loudness::run(&lib.db, "ffmpeg", false)
        .await
        .unwrap();
    let state = "SELECT group_concat(replay_state, ',') FROM (SELECT replay_state FROM track_file ORDER BY path)";
    assert_eq!(
        lib.q::<String>(state).await,
        "4,1,4,1",
        "nothing measured when off"
    );
    super::super::loudness::run(&lib.db, "ffmpeg", true)
        .await
        .unwrap();
    assert_eq!(lib.q::<String>(state).await, "2,1,2,1");
    let gain = "SELECT round(max(replay_track_gain) - min(replay_track_gain)) FROM track_file WHERE replay_state = 2";
    assert_eq!(lib.q::<f64>(gain).await, 20.0, "20 dB apart");
    assert_eq!(
        lib.q::<f64>("SELECT replay_track_gain FROM track_file WHERE path = 'tagged.flac'")
            .await,
        -4.5
    );
    assert_eq!(
        lib.q::<f64>("SELECT replay_track_gain FROM track_file WHERE path = 'opus.opus'")
            .await,
        0.0,
        "-5 dB to -23 LUFS is 0 to -18"
    );
    assert_eq!(
        lib.q::<i64>(
            "SELECT count(DISTINCT replay_album_gain) FROM track_file WHERE replay_state = 2"
        )
        .await,
        1,
        "one gain for the album"
    );
    lib.scanner.scan(true).await.unwrap();
    assert_eq!(
        lib.q::<String>(state).await,
        "2,1,2,1",
        "a full scan keeps it"
    );
    tone("loud.flac", "-10dB", None);
    lib.scanner.scan(false).await.unwrap();
    assert_eq!(
        lib.q::<String>(state).await,
        "0,1,2,1",
        "a changed file is looked at again"
    );
}

/// A second music folder, scanned into the same library.
async fn second(lib: &Lib) -> (PathBuf, Vec<Scanner>) {
    let other = lib.root.with_extension("disk2");
    let _ = std::fs::remove_dir_all(&other);
    write_song(&lib.root, "A/One/1.wav", &SONG);
    write_song(
        &other,
        "B/Two/1.wav",
        &Song {
            title: "Second disk",
            album: "Two",
            ..SONG
        },
    );
    std::fs::write(other.join("B/Two/cover.jpg"), b"jpg").unwrap();
    let scanners = Scanner::all(&lib.db, &[lib.root.clone(), other.clone()])
        .await
        .unwrap();
    for s in &scanners {
        let stats = s.scan(false).await.unwrap();
        assert!(stats.errors.is_empty() && stats.offline.is_empty());
    }
    (other, scanners)
}

const PRESENT: &str = "SELECT count(*) FROM track_file WHERE missing = 0";

#[tokio::test]
async fn an_unplugged_disk_keeps_its_songs_and_comes_back() {
    let lib = Lib::new("unplugged").await;
    let (other, scanners) = second(&lib).await;
    assert_eq!(lib.q::<i64>(PRESENT).await, 2);
    let cover = "SELECT cover_ref FROM album WHERE title = 'Two'";
    let expected = format!("file:{}", other.join("B/Two/cover.jpg").display());
    assert_eq!(lib.q::<String>(cover).await, expected);
    let id = "SELECT id FROM track WHERE title = 'Second disk'";
    let before: String = lib.q(id).await;

    // The mount point is gone, then empty: neither tells anything about the songs.
    let away = other.with_extension("away");
    let _ = std::fs::remove_dir_all(&away);
    std::fs::rename(&other, &away).unwrap();
    for full in [false, true] {
        let stats = scanners[1].scan(full).await.unwrap();
        assert_eq!(stats.offline, [other.to_string_lossy()]);
        assert_eq!(lib.q::<i64>(PRESENT).await, 2);
    }
    std::fs::create_dir(&other).unwrap();
    assert_eq!(scanners[1].scan(false).await.unwrap().offline.len(), 1);
    assert_eq!(lib.q::<i64>(PRESENT).await, 2);
    // The other folder is scanned as usual meanwhile.
    assert!(scanners[0].scan(false).await.unwrap().offline.is_empty());

    std::fs::remove_dir(&other).unwrap();
    std::fs::rename(&away, &other).unwrap();
    let stats = scanners[1].scan(false).await.unwrap();
    assert!(stats.offline.is_empty());
    assert_eq!(stats.files_read, 0);
    assert_eq!(lib.q::<String>(id).await, before);
    std::fs::remove_dir_all(&other).unwrap();
}

#[tokio::test]
async fn an_emptied_folder_loses_its_songs_only_on_a_full_scan() {
    let lib = Lib::new("emptied").await;
    write_song(&lib.root, "A/One/1.wav", &SONG);
    lib.scanner.scan(false).await.unwrap();
    std::fs::remove_dir_all(lib.root.join("A")).unwrap();
    lib.scanner.scan(false).await.unwrap();
    assert_eq!(lib.q::<i64>(PRESENT).await, 1);
    let stats = lib.scanner.scan(true).await.unwrap();
    assert!(stats.offline.is_empty());
    assert_eq!(lib.q::<i64>(PRESENT).await, 0);
}

#[tokio::test]
async fn a_folder_out_of_the_configuration_leaves_then_returns_with_its_likes() {
    let lib = Lib::new("config").await;
    let (other, _) = second(&lib).await;
    lib.exec(
        "INSERT INTO user(id, username, password_hash) VALUES ('u', 'u', 'x');
         INSERT INTO annotation(user_id, item_type, item_id, starred_at)
         SELECT 'u', 'track', id, 5 FROM track WHERE title = 'Second disk';",
    )
    .await;
    let liked = "SELECT count(*) FROM annotation a JOIN track_file f ON f.track_id = a.item_id
                  WHERE a.starred_at = 5 AND f.missing = 0";
    assert_eq!(lib.q::<i64>(liked).await, 1);

    Scanner::all(&lib.db, std::slice::from_ref(&lib.root))
        .await
        .unwrap();
    assert_eq!(lib.q::<i64>(PRESENT).await, 1);
    assert_eq!(lib.q::<i64>(liked).await, 0);

    let back = Scanner::all(&lib.db, &[lib.root.clone(), other.clone()])
        .await
        .unwrap();
    back[1].scan(false).await.unwrap();
    assert_eq!(lib.q::<i64>(PRESENT).await, 2);
    assert_eq!(lib.q::<i64>(liked).await, 1);

    // The second folder becomes the main one, and the reverse: nothing is lost.
    let swapped = Scanner::all(&lib.db, &[other.clone(), lib.root.clone()])
        .await
        .unwrap();
    for s in &swapped {
        s.scan(false).await.unwrap();
    }
    assert_eq!(lib.q::<i64>(PRESENT).await, 2);
    assert_eq!(lib.q::<i64>(liked).await, 1);
    std::fs::remove_dir_all(&other).unwrap();
}

#[cfg(unix)]
#[tokio::test]
async fn a_folder_that_cannot_be_read_keeps_its_songs() {
    use std::os::unix::fs::PermissionsExt;
    let lib = Lib::new("denied").await;
    write_song(&lib.root, "A/One/1.wav", &SONG);
    write_song(
        &lib.root,
        "B/Two/1.wav",
        &Song {
            title: "Other",
            album: "Two",
            ..SONG
        },
    );
    lib.scanner.scan(false).await.unwrap();
    let denied = lib.root.join("B");
    let set = |mode| std::fs::set_permissions(&denied, PermissionsExt::from_mode(mode)).unwrap();
    set(0o000);
    // Root reads everything: nothing to test there.
    let readable = std::fs::read_dir(&denied).is_ok();
    let stats = lib.scanner.scan(false).await.unwrap();
    set(0o755);
    assert_eq!(stats.errors.is_empty(), readable);
    assert_eq!(lib.q::<i64>(PRESENT).await, 2);
}

#[tokio::test]
async fn an_unplugged_disk_does_not_hold_the_volume_of_the_others() {
    let lib = Lib::new("unplugged-volume").await;
    let (other, _scanners) = second(&lib).await;
    let away = lib.root.with_extension("away");
    let _ = std::fs::remove_dir_all(&away);
    std::fs::rename(&lib.root, &away).unwrap();
    super::super::loudness::run(&lib.db, "ffmpeg", false)
        .await
        .unwrap();
    let state = "SELECT group_concat(replay_state, ',') FROM (SELECT replay_state FROM track_file ORDER BY path)";
    assert_eq!(lib.q::<String>(state).await, "0,4");
    std::fs::rename(&away, &lib.root).unwrap();
    let _ = std::fs::remove_dir_all(&other);
}

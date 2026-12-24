//! The watched import folder, on real files.

use super::*;
use crate::testing::{SONG, Song, temp_dir, wav, write_song};

struct Case {
    inbox: Inbox,
    base: PathBuf,
}

impl Case {
    fn new(name: &str) -> Self {
        let base = temp_dir(&format!("inbox-{name}"));
        let (dir, root) = (base.join("in"), base.join("music"));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::create_dir_all(&root).unwrap();
        let inbox = Inbox {
            dir,
            root,
            online: None,
            library: None,
            journal: None,
        };
        Self { inbox, base }
    }

    async fn pass(&self) -> Result<Option<String>> {
        self.inbox
            .pass(&mut HashMap::new(), Duration::ZERO, &Default::default())
            .await
    }

    fn drop_raw(&self, rel: &str, data: &[u8]) {
        let p = self.inbox.dir.join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, data).unwrap();
    }

    fn files(&self, of: &Path) -> Vec<String> {
        let mut out = Vec::new();
        let mut todo = vec![of.to_owned()];
        while let Some(d) = todo.pop() {
            for e in std::fs::read_dir(d).unwrap().filter_map(Result::ok) {
                match e.path().is_dir() {
                    true => todo.push(e.path()),
                    false => out.push(slashes(e.path().strip_prefix(of).unwrap())),
                }
            }
        }
        out.sort();
        out
    }

    fn library(&self) -> Vec<String> {
        self.files(&self.inbox.root)
    }

    fn waiting(&self) -> Vec<String> {
        self.files(&self.inbox.dir)
    }

    fn service(&self) -> InboxService {
        InboxService {
            dir: self.inbox.dir.clone(),
            wake: Default::default(),
            status: Default::default(),
        }
    }
}

impl Drop for Case {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.base);
    }
}

#[tokio::test]
async fn files_a_tagged_song_without_touching_it() {
    let c = Case::new("tagged");
    write_song(&c.inbox.dir, "x/whatever.wav", &SONG);
    c.drop_raw("x/cover.jpg", b"jpg");
    c.drop_raw("x/whatever.lrc", b"[00:01.00]la");
    let before = std::fs::read(c.inbox.dir.join("x/whatever.wav")).unwrap();
    c.pass().await.unwrap();
    assert_eq!(
        c.library(),
        [
            "Sigur Rós/Takk/03 - Hoppípolla.lrc",
            "Sigur Rós/Takk/03 - Hoppípolla.wav",
            "Sigur Rós/Takk/cover.jpg"
        ]
    );
    let after = std::fs::read(c.inbox.root.join("Sigur Rós/Takk/03 - Hoppípolla.wav")).unwrap();
    assert_eq!(before, after);
    assert!(c.waiting().is_empty());
    assert!(!c.inbox.dir.join("x").exists());
    assert!(c.inbox.dir.exists());
}

#[tokio::test]
async fn completes_the_tags_from_the_names() {
    let c = Case::new("names");
    c.drop_raw("Air - Moon Safari/02. Sexy Boy.wav", &wav());
    c.drop_raw("Daft Punk - Da Funk.wav", &wav());
    c.pass().await.unwrap();
    assert_eq!(
        c.library(),
        [
            "Air/Moon Safari/02 - Sexy Boy.wav",
            "Daft Punk/Unknown Album/Da Funk.wav"
        ]
    );
    let info = read_file(&c.inbox.root.join("Air/Moon Safari/02 - Sexy Boy.wav")).unwrap();
    assert_eq!(info.title, "Sexy Boy");
    assert_eq!(info.artists, ["Air"]);
    assert_eq!(info.album.as_deref(), Some("Moon Safari"));
    assert_eq!(info.track_number, Some(2));
}

#[tokio::test]
async fn keeps_what_it_cannot_file_and_says_why() {
    let c = Case::new("failed");
    c.drop_raw("sub/noise.mp3", b"not audio at all");
    c.drop_raw("mystery.wav", &wav());
    write_song(&c.inbox.dir, "one.wav", &SONG);
    c.pass().await.unwrap();
    write_song(&c.inbox.dir, "again.wav", &SONG);
    c.pass().await.unwrap();
    assert_eq!(c.library(), ["Sigur Rós/Takk/03 - Hoppípolla.wav"]);
    let failures = c.service().failures();
    let of: Vec<_> = failures
        .iter()
        .map(|f| (f.path.as_str(), f.reason.unwrap()))
        .collect();
    assert_eq!(
        of,
        [
            ("again.wav", InboxReason::Exists),
            ("mystery.wav", InboxReason::Unidentified),
            ("sub/noise.mp3", InboxReason::Unreadable)
        ]
    );
    assert_eq!(
        failures[0].detail.as_deref(),
        Some("Sigur Rós/Takk/03 - Hoppípolla.wav")
    );
    // Nothing is taken again from there.
    c.pass().await.unwrap();
    assert_eq!(c.service().failures().len(), 3);
}

#[tokio::test]
async fn puts_a_failed_file_back() {
    let c = Case::new("retry");
    c.drop_raw("a/mystery.wav", &wav());
    c.drop_raw("secret.wav", &wav());
    c.pass().await.unwrap();
    let s = c.service();
    for bad in ["", "../music", "/etc/passwd", "a", "nope.wav"] {
        assert!(s.retry(Some(bad)).is_err(), "{bad}");
    }
    assert_eq!(s.retry(Some("a/mystery.wav")).unwrap(), 1);
    assert!(c.waiting().contains(&"a/mystery.wav".to_owned()));
    assert!(!c.inbox.dir.join("failed/a").exists());
    assert_eq!(s.retry(None).unwrap(), 1);
    assert_eq!(c.waiting(), ["a/mystery.wav", "secret.wav"]);
}

#[tokio::test]
async fn waits_for_the_end_of_a_copy() {
    let c = Case::new("copy");
    write_song(&c.inbox.dir, "one.wav", &SONG);
    let (mut seen, status) = (HashMap::new(), Mutex::default());
    let settled = Duration::from_millis(80);
    c.inbox.pass(&mut seen, settled, &status).await.unwrap();
    assert!(c.library().is_empty());
    assert_eq!(status.lock().unwrap().waiting, 1);
    // It grows: the wait starts again.
    tokio::time::sleep(settled).await;
    let mut more = std::fs::read(c.inbox.dir.join("one.wav")).unwrap();
    more.extend([0; 64]);
    std::fs::write(c.inbox.dir.join("one.wav"), more).unwrap();
    c.inbox.pass(&mut seen, settled, &status).await.unwrap();
    assert!(c.library().is_empty());
    tokio::time::sleep(settled).await;
    c.inbox.pass(&mut seen, settled, &status).await.unwrap();
    assert_eq!(c.library().len(), 1);
    assert_eq!(status.lock().unwrap().waiting, 0);
}

#[tokio::test]
async fn a_missing_library_leaves_everything_in_place() {
    let c = Case::new("gone");
    write_song(&c.inbox.dir, "one.wav", &SONG);
    std::fs::remove_dir_all(&c.inbox.root).unwrap();
    assert!(c.pass().await.is_err());
    assert_eq!(c.waiting(), ["one.wav"]);
    assert!(!c.inbox.root.exists());
}

#[tokio::test]
async fn refuses_a_folder_inside_the_library() {
    let c = Case::new("inside");
    let inbox = Inbox {
        dir: c.inbox.root.join("in"),
        root: c.inbox.root.clone(),
        online: None,
        library: None,
        journal: None,
    };
    assert!(inbox.start().is_err());
}

#[test]
fn numbers_before_a_title() {
    assert_eq!(leading_number("03 - Song"), (Some(3), "Song"));
    assert_eq!(leading_number("03 Song"), (Some(3), "Song"));
    assert_eq!(leading_number("12. Song"), (Some(12), "Song"));
    assert_eq!(leading_number("99 Luftballons"), (None, "99 Luftballons"));
    assert_eq!(leading_number("1999"), (None, "1999"));
    assert_eq!(leading_number("Song"), (None, "Song"));
}

#[test]
fn a_tagged_file_keeps_its_own_title() {
    let info = FileInfo {
        title: "Real".into(),
        artists: vec!["A".into()],
        ..Default::default()
    };
    assert_eq!(
        Fill::from_name(Path::new("B - Other.mp3"), &info),
        Fill::default()
    );
    let _ = Song { ..SONG };
}

#[tokio::test]
async fn one_file_at_fault_does_not_hold_the_others() {
    use std::os::unix::fs::PermissionsExt;
    let c = Case::new("locked");
    c.drop_raw("a.wav", &wav());
    let locked = c.inbox.dir.join("a.wav");
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
    if std::fs::File::open(&locked).is_ok() {
        return; // run as root: nothing is locked
    }
    write_song(&c.inbox.dir, "b.wav", &SONG);
    let held = c.pass().await.unwrap();
    assert_eq!(c.library(), ["Sigur Rós/Takk/03 - Hoppípolla.wav"]);
    // It stays, and the console says why.
    assert_eq!(c.waiting(), ["a.wav"]);
    assert!(held.unwrap().starts_with("a.wav cannot be read"));
}

#[tokio::test]
async fn a_folder_inside_another_music_folder_is_refused() {
    let c = Case::new("other");
    let other = c.base.join("disk2");
    std::fs::create_dir_all(&other).unwrap();
    let db = crate::db::Db::memory().unwrap();
    let scanners = super::super::scanner::Scanner::all(&db, &[c.inbox.root.clone(), other.clone()])
        .await
        .unwrap();
    let inbox = Inbox {
        dir: other.join("in"),
        root: c.inbox.root.clone(),
        online: None,
        library: Some(LibraryService::start(scanners, None)),
        journal: None,
    };
    assert!(inbox.start().is_err());
}

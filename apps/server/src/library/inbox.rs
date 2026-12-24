//! The watched import folder (issue #25): audio files dropped in it are completed (missing tags,
//! cover), filed in the library as `Album Artist/Album/NN - Title.ext`, then scanned.
//!
//! A file is never lost. It is copied into the library, checked, and only then taken out of the
//! folder. One that cannot be filed goes to `failed/`, next to a text file that says why. When it
//! is the library that cannot be written (full, read-only), files wait where they are.
//!
//! The tags a file has are never replaced: only what is missing is written.

use std::{
    collections::{BTreeMap, HashMap, HashSet},
    io::Write,
    path::{Component, Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, Instant, SystemTime},
};

use anyhow::{Context, Result, bail};
use lofty::{
    config::WriteOptions,
    file::TaggedFileExt,
    picture::{Picture, PictureType},
    probe::Probe,
    tag::{Accessor, ItemKey, Tag, TagExt, TagType},
};
use serde::{Deserialize, Serialize};
use tokio::sync::Notify;
use ts_rs::TS;

use super::{
    LibraryService,
    read::{FileInfo, is_audio, read_file, split_artists},
    tags,
};
use crate::{
    journal::{Entry, Journal},
    matcher,
    online::Deezer,
};

/// Folder of the files that could not be filed, inside the watched one.
const FAILED: &str = "failed";
/// The folder is looked at this often: cheap on a small folder, and it works on network shares,
/// where changes are not signalled.
const POLL: Duration = Duration::from_secs(10);
/// A file is taken once its size and date have not moved for this long: it is fully copied.
const SETTLED: Duration = Duration::from_secs(10);
/// Pause after the library could not be written.
const PAUSE: Duration = Duration::from_secs(300);
/// Files the system leaves in folders: they do not keep an emptied folder.
const LITTER: &[&str] = &[".DS_Store", "Thumbs.db", "desktop.ini"];

/// Why a file could not be filed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum InboxReason {
    /// Not an audio file the server can read, or a damaged one.
    Unreadable,
    /// No artist or title, in its tags or its name.
    Unidentified,
    /// The library already has a file there.
    Exists,
}

impl InboxReason {
    const ALL: [Self; 3] = [Self::Unreadable, Self::Unidentified, Self::Exists];

    /// The text left next to the file.
    fn text(self) -> &'static str {
        match self {
            Self::Unreadable => {
                "This file cannot be read as audio: it is damaged, incomplete or not supported."
            }
            Self::Unidentified => {
                "The artist or the title is unknown. Add them to the tags of the file, or name it \"Artist - Title\", then drop it again."
            }
            Self::Exists => "The library already has this song.",
        }
    }
}

/// A file that could not be filed.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct InboxFailure {
    /// Relative to the `failed` folder.
    pub path: String,
    /// Unknown when its text file is gone.
    pub reason: Option<InboxReason>,
    pub detail: Option<String>,
}

/// The watched import folder, as the console shows it.
#[derive(Debug, Clone, Default, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct InboxStatus {
    pub path: String,
    /// Audio files waiting.
    pub waiting: u32,
    /// Files put in the library since the server started.
    pub filed: u32,
    /// Why nothing is taken for now (the library cannot be written, the folder cannot be read).
    pub error: Option<String>,
}

/// Handle to the watching task.
#[derive(Clone)]
pub struct InboxService {
    dir: PathBuf,
    wake: Arc<Notify>,
    status: Arc<Mutex<InboxStatus>>,
}

impl InboxService {
    pub fn status(&self) -> InboxStatus {
        self.status
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    /// The files that could not be filed, by path.
    pub fn failures(&self) -> Vec<InboxFailure> {
        let failed = self.dir.join(FAILED);
        list(&failed)
            .unwrap_or_default()
            .into_iter()
            .map(|f| {
                let note = std::fs::read_to_string(note_of(&failed.join(&f.rel))).ok();
                let (reason, detail) = note.as_deref().map(parse_note).unwrap_or_default();
                InboxFailure {
                    path: slashes(&f.rel),
                    reason,
                    detail,
                }
            })
            .collect()
    }

    /// Puts a file of the `failed` folder back in the watched one (`None`: all of them). Returns
    /// how many were put back.
    pub fn retry(&self, path: Option<&str>) -> Result<usize> {
        let failed = self.dir.join(FAILED);
        let rels: Vec<PathBuf> = match path {
            Some(p) => {
                let rel = PathBuf::from(p);
                if p.is_empty()
                    || !rel.components().all(|c| matches!(c, Component::Normal(_)))
                    || !list(&failed)?.iter().any(|f| f.rel == rel)
                {
                    bail!("no such file");
                }
                vec![rel]
            }
            None => list(&failed)?.into_iter().map(|f| f.rel).collect(),
        };
        for rel in &rels {
            let from = failed.join(rel);
            let to = free_name(&self.dir.join(rel));
            create_parent(&to)?;
            std::fs::rename(&from, &to)?;
            let _ = std::fs::remove_file(note_of(&from));
            remove_empty(&failed, from.parent());
        }
        self.wake.notify_one();
        Ok(rels.len())
    }
}

pub struct Inbox {
    pub dir: PathBuf,
    /// The library folder the files go to.
    pub root: PathBuf,
    /// Completes the missing album, number, date and cover, when the online catalog is on.
    pub online: Option<Arc<Deezer>>,
    pub library: Option<LibraryService>,
    pub journal: Option<Journal>,
}

/// What became of a file.
#[derive(Debug, PartialEq)]
enum Outcome {
    /// Filed there, relative to the library.
    Filed(PathBuf),
    Refused(InboxReason, String),
    /// Stays in the folder for a next time, without holding the others: still being copied, gone
    /// meanwhile, or not ours to read (then, why).
    Later(Option<String>),
}

impl Inbox {
    /// Starts watching. The folder is created if needed; it must be apart from the library.
    pub fn start(self) -> Result<InboxService> {
        std::fs::create_dir_all(&self.dir)
            .with_context(|| format!("creating {}", self.dir.display()))?;
        let real = |p: &Path| std::fs::canonicalize(p).unwrap_or_else(|_| p.to_owned());
        let dir = real(&self.dir);
        let others = self.library.iter().flat_map(|l| l.roots());
        for folder in std::iter::once(&self.root).chain(others) {
            let root = real(folder);
            if dir.starts_with(&root) || root.starts_with(&dir) {
                bail!(
                    "the import folder {} and the music folder {} must be apart: neither inside the other",
                    self.dir.display(),
                    folder.display()
                );
            }
        }
        let service = InboxService {
            dir: self.dir.clone(),
            wake: Arc::new(Notify::new()),
            status: Arc::new(Mutex::new(InboxStatus {
                path: self.dir.to_string_lossy().into_owned(),
                ..Default::default()
            })),
        };
        let this = service.clone();
        tokio::spawn(async move {
            let mut seen = HashMap::new();
            loop {
                let (error, wait) = match self.pass(&mut seen, SETTLED, &this.status).await {
                    Ok(held) => (held, POLL),
                    Err(e) => (Some(format!("{e:#}")), PAUSE),
                };
                {
                    let mut s = this.status.lock().unwrap_or_else(|e| e.into_inner());
                    if let Some(e) = error.as_ref().filter(|e| s.error.as_ref() != Some(e)) {
                        tracing::error!("import folder: {e}");
                    }
                    s.error = error;
                }
                let _ = tokio::time::timeout(wait, this.wake.notified()).await;
            }
        });
        Ok(service)
    }

    /// Files everything that is ready. An error means the library or the folder is at fault, not
    /// a file: the files stay. Answers why a file is held, if one is.
    async fn pass(
        &self,
        seen: &mut HashMap<PathBuf, (u64, SystemTime, Instant)>,
        settled: Duration,
        status: &Mutex<InboxStatus>,
    ) -> Result<Option<String>> {
        let dir = self.dir.clone();
        let files = tokio::task::spawn_blocking(move || list(&dir))
            .await?
            .with_context(|| format!("reading {}", self.dir.display()))?;
        let update =
            |f: &dyn Fn(&mut InboxStatus)| f(&mut status.lock().unwrap_or_else(|e| e.into_inner()));
        update(&|s| s.waiting = files.len() as u32);

        let now = Instant::now();
        let mut ready = Vec::new();
        let mut next = HashMap::new();
        for f in &files {
            let since = match seen.get(&f.rel) {
                Some((size, date, since)) if (*size, *date) == (f.size, f.modified) => *since,
                _ => now,
            };
            if now.duration_since(since) >= settled {
                ready.push(f);
            }
            next.insert(f.rel.clone(), (f.size, f.modified, since));
        }
        *seen = next;

        // Where the songs of each folder went: its pictures follow them.
        let mut went: BTreeMap<PathBuf, HashSet<PathBuf>> = BTreeMap::new();
        let mut filed = 0;
        let mut result = Ok(None);
        for f in ready {
            let outcome = match self.file(f).await {
                Ok(o) => o,
                Err(e) => {
                    result = Err(e);
                    break;
                }
            };
            if let Outcome::Later(why) = outcome {
                if let Ok(held @ None) = &mut result {
                    *held = why;
                }
                continue;
            }
            seen.remove(&f.rel);
            let folder = f.rel.parent().unwrap_or(Path::new("")).to_owned();
            match outcome {
                Outcome::Later(_) => {}
                Outcome::Filed(dest) => {
                    tracing::info!("filed {} as {}", f.rel.display(), dest.display());
                    filed += 1;
                    let to = dest.parent().unwrap_or(Path::new("")).to_owned();
                    went.entry(folder).or_default().insert(to);
                    update(&|s| s.filed += 1);
                }
                Outcome::Refused(reason, detail) => {
                    tracing::warn!("{} not filed ({reason:?}): {detail}", f.rel.display());
                    let (dir, rel) = (self.dir.clone(), f.rel.clone());
                    tokio::task::spawn_blocking(move || refuse(&dir, &rel, reason, &detail))
                        .await??;
                    if let Some(j) = &self.journal {
                        j.log(Entry::new("inbox.failed").target(slashes(&f.rel)));
                    }
                }
            }
            update(&|s| s.waiting = s.waiting.saturating_sub(1));
        }
        let (dir, root) = (self.dir.clone(), self.root.clone());
        tokio::task::spawn_blocking(move || {
            for (folder, to) in went {
                tidy(&dir, &folder, &root, &to);
            }
        })
        .await?;
        if filed > 0
            && let Some(lib) = &self.library
        {
            lib.request(false);
        }
        result
    }

    async fn file(&self, f: &Waiting) -> Result<Outcome> {
        let path = self.dir.join(&f.rel);
        let p = path.clone();
        let info = match tokio::task::spawn_blocking(move || read_file(&p)).await? {
            Ok(i) if i.duration_ms > 0 => i,
            Ok(_) => {
                return Ok(Outcome::Refused(
                    InboxReason::Unreadable,
                    "no sound found in it".into(),
                ));
            }
            // Gone meanwhile, or not ours to read: not a damaged file.
            Err(e) if std::fs::File::open(&path).is_err() => {
                let why = path
                    .exists()
                    .then(|| format!("{} cannot be read: {e:#}", f.rel.display()));
                return Ok(Outcome::Later(why));
            }
            Err(e) => return Ok(Outcome::Refused(InboxReason::Unreadable, format!("{e:#}"))),
        };
        let mut fill = Fill::from_name(&f.rel, &info);
        let artist = info.artists.first().or(fill.artists.first()).cloned();
        let (Some(artist), Some(title)) = (artist, fill.title_of(&info)) else {
            return Ok(Outcome::Refused(
                InboxReason::Unidentified,
                f.rel.to_string_lossy().into_owned(),
            ));
        };
        if let Some(online) = &self.online
            && let Err(e) = fill.complete(online, &info, &artist, &title).await
        {
            tracing::debug!("{}: online catalog: {e:#}", f.rel.display());
        }
        let ext = f
            .rel
            .extension()
            .map(|e| e.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default();
        let rel = fill.destination(&info, &artist, &title, &ext);
        let (root, size, modified) = (self.root.clone(), f.size, f.modified);
        tokio::task::spawn_blocking(move || put(&path, &root, rel, &fill, size, modified)).await?
    }
}

/// An audio file of the folder.
#[derive(Debug, Clone)]
struct Waiting {
    rel: PathBuf,
    size: u64,
    modified: SystemTime,
}

/// The audio files under `dir`, by path; `failed/` and hidden entries left out, links not
/// followed.
fn list(dir: &Path) -> std::io::Result<Vec<Waiting>> {
    let mut out = Vec::new();
    let mut todo = vec![PathBuf::new()];
    while let Some(rel) = todo.pop() {
        let entries = match std::fs::read_dir(dir.join(&rel)) {
            Ok(e) => e,
            Err(e) if rel.as_os_str().is_empty() => return Err(e),
            Err(_) => continue,
        };
        for entry in entries.filter_map(Result::ok) {
            let name = entry.file_name();
            let path = rel.join(&name);
            if name.to_string_lossy().starts_with('.') || path == Path::new(FAILED) {
                continue;
            }
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_dir() {
                todo.push(path);
            } else if kind.is_file()
                && is_audio(&path)
                && let Ok(meta) = entry.metadata()
            {
                out.push(Waiting {
                    rel: path,
                    size: meta.len(),
                    modified: meta.modified().unwrap_or(SystemTime::UNIX_EPOCH),
                });
            }
        }
    }
    out.sort_by(|a, b| a.rel.cmp(&b.rel));
    Ok(out)
}

/// What is missing from the tags of a file, found in its name, its folders or online.
#[derive(Debug, Default, PartialEq)]
struct Fill {
    title: Option<String>,
    artists: Vec<String>,
    album: Option<String>,
    album_artist: Option<String>,
    track: Option<u32>,
    disc: Option<u32>,
    date: Option<String>,
    isrc: Option<String>,
    cover: Option<Vec<u8>>,
}

impl Fill {
    /// `Artist - Title`, `NN - Title`, and the folders `Artist/Album` or `Artist - Album`.
    fn from_name(rel: &Path, info: &FileInfo) -> Self {
        let stem = rel
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default();
        let mut fill = Self::default();
        // Without a title in the tags, the reader gives the name of the file.
        if info.title != stem {
            return fill;
        }
        let (number, rest) = leading_number(&stem);
        let folders: Vec<String> = rel
            .parent()
            .map(|p| {
                p.components()
                    .map(|c| c.as_os_str().to_string_lossy().trim().to_owned())
                    .collect()
            })
            .unwrap_or_default();
        let (folder_artist, folder_album) = match folders.as_slice() {
            [.., artist, album] => (Some(artist.clone()), Some(album.clone())),
            [one] => match one.split_once(" - ") {
                Some((a, b)) => (Some(a.trim().to_owned()), Some(b.trim().to_owned())),
                None => (None, None),
            },
            [] => (None, None),
        };
        let title = match rest.split_once(" - ") {
            Some((a, b)) if !a.trim().is_empty() && !b.trim().is_empty() => {
                fill.artists = names(a);
                b.trim()
            }
            _ => {
                fill.artists = folder_artist.as_deref().map(names).unwrap_or_default();
                rest.trim()
            }
        };
        fill.title = Some(title.to_owned()).filter(|t| !t.is_empty());
        fill.track = number.filter(|_| info.track_number.is_none());
        fill.album = folder_album.filter(|a| info.album.is_none() && !a.is_empty());
        if !info.artists.is_empty() {
            fill.artists.clear();
        }
        fill
    }

    fn title_of(&self, info: &FileInfo) -> Option<String> {
        self.title
            .clone()
            .or_else(|| Some(info.title.clone()))
            .filter(|t| !t.trim().is_empty())
    }

    /// Asks the online catalog for what is still missing. Only the same song counts: title,
    /// artist and length alike, and its album only if the file names no other.
    async fn complete(
        &mut self,
        online: &Deezer,
        info: &FileInfo,
        artist: &str,
        title: &str,
    ) -> Result<()> {
        let album = info.album.clone().or_else(|| self.album.clone());
        if album.is_some() && info.has_cover {
            return Ok(());
        }
        let wanted = matcher::normalize(artist);
        let q = match &album {
            Some(a) => format!("{artist} {title} {a}"),
            None => format!("{artist} {title}"),
        };
        let found = online.search_tracks(&q, 10).await?.into_iter().find(|t| {
            t.artists()
                .iter()
                .any(|a| matcher::normalize(&a.name) == wanted)
                && matcher::same_title(&t.title, title)
                && (t.duration - info.duration_ms / 1000).abs() <= 3
                && match (&album, &t.album) {
                    (Some(a), Some(b)) => matcher::same_title(a, &b.title),
                    (None, b) => b.is_some(),
                    (Some(_), None) => false,
                }
        });
        let Some(found) = found else { return Ok(()) };
        // The full record has the number, the date and the ISRC.
        let t = online.track(found.id).await?.unwrap_or(found);
        let number = |n: Option<i64>| n.and_then(|n| u32::try_from(n).ok()).filter(|n| *n > 0);
        if info.track_number.is_none() {
            self.track = self.track.or(number(t.track_position));
        }
        if info.disc_number.is_none() {
            self.disc = number(t.disk_number);
        }
        if info.release_date.is_none() {
            self.date = t.release_date.clone();
        }
        if info.isrc.is_none() {
            self.isrc = t.isrc.clone();
        }
        let Some(al) = t.album.clone() else {
            return Ok(());
        };
        if album.is_none() {
            self.album = Some(al.title.clone());
        }
        if info.album_artists.is_empty()
            && let Some(full) = online.album(al.id).await?
        {
            self.album_artist = full.artist.map(|a| a.name);
        }
        if !info.has_cover
            && let Some(url) = &al.cover_xl
        {
            self.cover = Some(online.picture(url).await?).filter(|c| !c.is_empty());
        }
        Ok(())
    }

    fn destination(&self, info: &FileInfo, artist: &str, title: &str, ext: &str) -> PathBuf {
        let album_artist = info
            .album_artists
            .first()
            .cloned()
            .or_else(|| self.album_artist.clone())
            .or_else(|| info.compilation.then(|| "Various Artists".to_owned()))
            .unwrap_or_else(|| artist.to_owned());
        tags::file_path(
            &album_artist,
            info.album.as_deref().or(self.album.as_deref()),
            info.disc_number.or(self.disc).map(i64::from),
            info.track_number.or(self.track).map(i64::from),
            title,
            ext,
        )
    }

    fn is_empty(&self) -> bool {
        *self == Self::default()
    }

    /// Writes what is missing in the tags of `path`; what is there stays.
    fn write(&self, path: &Path) -> Result<()> {
        if self.is_empty() {
            return Ok(());
        }
        let mut tagged = Probe::open(path)?.guess_file_type()?.read()?;
        let mut kind = tagged.primary_tag_type();
        if kind == TagType::RiffInfo {
            kind = TagType::Id3v2;
        }
        if tagged.tag(kind).is_none() {
            // Starts from the other tag the file has, if any (an old ID3v1…).
            let mut tag = tagged
                .first_tag()
                .cloned()
                .unwrap_or_else(|| Tag::new(kind));
            tag.re_map(kind);
            tagged.insert_tag(tag);
        }
        let tag = tagged.tag_mut(kind).context("no tag")?;
        let mut text = |key: ItemKey, value: Option<&str>| {
            if let Some(v) = value
                && tag.get_string(&key).is_none_or(|t| t.trim().is_empty())
            {
                tag.insert_text(key, v.to_owned());
            }
        };
        text(ItemKey::TrackTitle, self.title.as_deref());
        let artists = self.artists.join("; ");
        text(
            ItemKey::TrackArtist,
            Some(artists.as_str()).filter(|a| !a.is_empty()),
        );
        text(ItemKey::AlbumTitle, self.album.as_deref());
        text(ItemKey::AlbumArtist, self.album_artist.as_deref());
        text(ItemKey::RecordingDate, self.date.as_deref());
        text(ItemKey::Isrc, self.isrc.as_deref());
        if let (Some(n), None) = (self.track, tag.track()) {
            tag.set_track(n);
        }
        if let (Some(d), None) = (self.disc, tag.disk()) {
            tag.set_disk(d);
        }
        if let (Some(data), true) = (&self.cover, tag.pictures().is_empty()) {
            tag.push_picture(Picture::new_unchecked(
                PictureType::CoverFront,
                Some(tags::mime(data)),
                None,
                data.clone(),
            ));
        }
        tag.save_to_path(path, WriteOptions::default())
            .context("writing tags")
    }
}

fn names(value: &str) -> Vec<String> {
    split_artists(value)
        .into_iter()
        .filter(|a| !a.is_empty())
        .collect()
}

/// `03 - Title`, `03. Title`, `03 Title` → (3, "Title"); a name that is only a number is a title.
fn leading_number(stem: &str) -> (Option<u32>, &str) {
    let digits = stem.bytes().take_while(u8::is_ascii_digit).count();
    let rest = &stem[digits..];
    let title = rest.trim_start_matches([' ', '.', '-', '_', ')']);
    // Three digits and more, or no separator: part of the title ("1999", "99 Luftballons" with
    // two is taken for a number only before a dash or a dot).
    let separated = rest.starts_with(['.', '-', '_', ')']) || rest.trim_start().starts_with("- ");
    let zero = stem.starts_with('0');
    match stem[..digits].parse() {
        Ok(n) if digits <= 2 && n > 0 && !title.is_empty() && (separated || zero) => {
            (Some(n), title)
        }
        _ => (None, stem),
    }
}

/// Copies the file into the library, completes its tags there, then removes it from the folder.
fn put(
    from: &Path,
    root: &Path,
    rel: PathBuf,
    fill: &Fill,
    size: u64,
    modified: SystemTime,
) -> Result<Outcome> {
    let dest = root.join(&rel);
    if dest.exists() {
        return Ok(Outcome::Refused(InboxReason::Exists, slashes(&rel)));
    }
    // A disk that is not mounted leaves its folder missing: never created in its place.
    if !root.is_dir() {
        bail!("the music folder {} cannot be reached", root.display());
    }
    create_parent(&dest)?;
    // Not an audio extension: the scan leaves it alone.
    let mut part = dest.clone().into_os_string();
    part.push(".part");
    let part = PathBuf::from(part);
    let copied = (|| -> Result<bool> {
        let n =
            std::fs::copy(from, &part).with_context(|| format!("copying to {}", root.display()))?;
        let now = std::fs::metadata(from)?;
        if n != size || now.len() != size || now.modified().ok() != Some(modified) {
            // Still being written after all.
            return Ok(false);
        }
        Ok(true)
    })();
    let done = match copied {
        Ok(true) => (|| -> Result<Option<String>> {
            if let Err(e) = fill.write(&part) {
                // Room or rights are the library's fault; anything else, the file's.
                let io = e
                    .downcast_ref::<std::io::Error>()
                    .is_some_and(|e| e.kind() != std::io::ErrorKind::InvalidData);
                return if io {
                    Err(e)
                } else {
                    Ok(Some(format!("{e:#}")))
                };
            }
            let mut f = std::fs::OpenOptions::new().append(true).open(&part)?;
            f.flush()?;
            f.sync_all()?;
            std::fs::rename(&part, &dest)?;
            Ok(None)
        })(),
        Ok(false) => {
            let _ = std::fs::remove_file(&part);
            remove_empty(root, dest.parent());
            return Ok(Outcome::Later(None));
        }
        Err(e) => Err(e),
    };
    match done {
        Ok(None) => {
            // Words of the song kept next to it: they follow.
            let lyrics = from.with_extension("lrc");
            let to = dest.with_extension("lrc");
            if lyrics.is_file() && !to.exists() && std::fs::copy(&lyrics, &to).is_ok() {
                let _ = std::fs::remove_file(&lyrics);
            }
            std::fs::remove_file(from).with_context(|| {
                format!(
                    "{} is in the library but cannot be removed from the import folder",
                    from.display()
                )
            })?;
            Ok(Outcome::Filed(rel))
        }
        Ok(Some(detail)) => {
            let _ = std::fs::remove_file(&part);
            remove_empty(root, dest.parent());
            Ok(Outcome::Refused(InboxReason::Unreadable, detail))
        }
        Err(e) => {
            let _ = std::fs::remove_file(&part);
            remove_empty(root, dest.parent());
            Err(e)
        }
    }
}

/// Moves a file to `failed/`, with the reason next to it.
fn refuse(dir: &Path, rel: &Path, reason: InboxReason, detail: &str) -> Result<()> {
    let to = free_name(&dir.join(FAILED).join(rel));
    create_parent(&to)?;
    std::fs::rename(dir.join(rel), &to)?;
    let _ = std::fs::write(note_of(&to), format!("{}\n\n{detail}\n", reason.text()));
    remove_empty(dir, dir.join(rel).parent());
    Ok(())
}

/// The text file next to a refused one: `song.mp3.txt`.
fn note_of(path: &Path) -> PathBuf {
    let mut p = path.as_os_str().to_owned();
    p.push(".txt");
    p.into()
}

fn parse_note(note: &str) -> (Option<InboxReason>, Option<String>) {
    let (first, rest) = note.split_once('\n').unwrap_or((note, ""));
    let reason = InboxReason::ALL.into_iter().find(|r| r.text() == first);
    (
        reason,
        Some(rest.trim().to_owned()).filter(|d| !d.is_empty()),
    )
}

/// Once a folder has no song left, its pictures go with the album, then it goes, if empty.
/// Anything else keeps it.
fn tidy(dir: &Path, folder: &Path, root: &Path, to: &HashSet<PathBuf>) {
    let from = dir.join(folder);
    if folder.as_os_str().is_empty() {
        return;
    }
    let files: Vec<PathBuf> = std::fs::read_dir(&from)
        .map(|e| {
            e.filter_map(Result::ok)
                .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
                .map(|e| e.path())
                .collect()
        })
        .unwrap_or_default();
    if files.iter().any(|f| is_audio(f)) {
        return;
    }
    if let (Some(to), 1) = (to.iter().next(), to.len()) {
        for f in &files {
            let picture = f.extension().is_some_and(|e| {
                ["jpg", "jpeg", "png", "webp"]
                    .contains(&e.to_string_lossy().to_ascii_lowercase().as_str())
            });
            let Some(name) = f.file_name().filter(|_| picture) else {
                continue;
            };
            let dest = root.join(to).join(name);
            if !dest.exists() && std::fs::copy(f, &dest).is_ok() {
                let _ = std::fs::remove_file(f);
            }
        }
    }
    remove_empty(dir, Some(&from));
}

/// Removes `folder` and the ones above it, up to `top` (kept), while they are empty.
fn remove_empty(top: &Path, folder: Option<&Path>) {
    let mut folder = folder;
    while let Some(f) = folder.filter(|f| *f != top && f.starts_with(top)) {
        let only_litter = std::fs::read_dir(f).is_ok_and(|entries| {
            entries
                .filter_map(Result::ok)
                .all(|e| LITTER.iter().any(|l| e.file_name() == *l))
        });
        if only_litter {
            for l in LITTER {
                let _ = std::fs::remove_file(f.join(l));
            }
        }
        if std::fs::remove_dir(f).is_err() {
            return;
        }
        folder = f.parent();
    }
}

/// `path`, or `name (2).ext`, `name (3).ext`… when it is taken.
fn free_name(path: &Path) -> PathBuf {
    let stem = path.file_stem().unwrap_or_default().to_string_lossy();
    let ext = path
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    std::iter::once(path.to_owned())
        .chain((2..).map(|n| path.with_file_name(format!("{stem} ({n}){ext}"))))
        .find(|p| !p.exists())
        .expect("endless")
}

fn create_parent(path: &Path) -> Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).with_context(|| format!("creating {}", dir.display()))?;
    }
    Ok(())
}

fn slashes(rel: &Path) -> String {
    rel.components()
        .map(|c| c.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/")
}

#[cfg(test)]
#[path = "inbox_tests.rs"]
mod tests;

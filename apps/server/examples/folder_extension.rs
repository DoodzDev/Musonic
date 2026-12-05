//! An audio extension (protocol v1) that serves the MP3 and FLAC files of a folder: the
//! smallest real extension, written with the reference implementation of the protocol.
//!
//! A track is found by its `providerTrackId` (the file name without its extension), or by
//! "<first artist> - <title>" matching a file name, case ignored.
//!
//! ```sh
//! MUSONIC_EXTENSION_TOKEN=<secret> cargo run --release --example folder_extension -- \
//!     /path/to/folder [127.0.0.1:8090]
//! ```
//!
//! Check it: `MUSONIC_EXTENSION_TOKEN=<secret> musonic-server extension check
//! http://127.0.0.1:8090 --provider-id <file name without extension>`.

use std::{
    collections::HashMap,
    os::unix::fs::FileExt,
    path::{Path, PathBuf},
    sync::Arc,
};

use anyhow::{Context, Result, ensure};
use async_trait::async_trait;
use bytes::Bytes;
use musonic_server::providers::{
    AudioFormat, AudioProvider, Quality, RangeFetcher, RemoteAudio, TrackQuery,
    extension::{Manifest, reference},
};

struct Folder {
    /// File name without extension, lowercase → file.
    files: HashMap<String, PathBuf>,
}

impl Folder {
    fn read(dir: &Path) -> Result<Self> {
        let mut files = HashMap::new();
        for entry in std::fs::read_dir(dir).with_context(|| format!("{}", dir.display()))? {
            let path = entry?.path();
            if format_of(&path).is_some()
                && let Some(stem) = path.file_stem().and_then(|s| s.to_str())
            {
                files.insert(stem.to_lowercase(), path);
            }
        }
        Ok(Self { files })
    }

    fn find(&self, track: &TrackQuery) -> Option<&PathBuf> {
        if let Some(id) = &track.provider_id {
            return self.files.get(&id.to_lowercase());
        }
        let artist = track.artists.first()?;
        self.files
            .get(&format!("{artist} - {}", track.title).to_lowercase())
    }
}

fn format_of(path: &Path) -> Option<(AudioFormat, Quality)> {
    match path.extension()?.to_str()?.to_lowercase().as_str() {
        "mp3" => Some((AudioFormat::Mp3, Quality::Mp3_320)),
        "flac" => Some((AudioFormat::Flac, Quality::Flac)),
        _ => None,
    }
}

struct FileRanges(Arc<std::fs::File>);

#[async_trait]
impl RangeFetcher for FileRanges {
    async fn fetch(&self, start: u64, end: u64) -> Result<Bytes> {
        let file = self.0.clone();
        let data = tokio::task::spawn_blocking(move || -> std::io::Result<Vec<u8>> {
            let mut buf = vec![0; (end - start + 1) as usize];
            file.read_exact_at(&mut buf, start)?;
            Ok(buf)
        })
        .await??;
        Ok(Bytes::from(data))
    }
}

#[async_trait]
impl AudioProvider for Folder {
    fn id(&self) -> &'static str {
        "folder"
    }

    async fn open(&self, track: &TrackQuery, wanted: Quality) -> Result<Option<RemoteAudio>> {
        let Some(path) = self.find(track) else {
            return Ok(None);
        };
        let Some((format, quality)) = format_of(path) else {
            return Ok(None);
        };
        if quality > wanted {
            return Ok(None);
        }
        let file = std::fs::File::open(path)?;
        let size = file.metadata()?.len();
        ensure!(size > 0, "{}: empty file", path.display());
        Ok(Some(RemoteAudio {
            size,
            format,
            quality,
            fetcher: Arc::new(FileRanges(Arc::new(file))),
        }))
    }
}

#[tokio::main]
async fn main() -> Result<()> {
    let mut args = std::env::args().skip(1);
    let dir = PathBuf::from(
        args.next()
            .context("usage: folder_extension <folder> [address]")?,
    );
    let address = args.next().unwrap_or_else(|| "127.0.0.1:8090".into());
    let token = std::env::var("MUSONIC_EXTENSION_TOKEN").unwrap_or_default();
    ensure!(!token.is_empty(), "set MUSONIC_EXTENSION_TOKEN");

    let folder = Folder::read(&dir)?;
    println!("{} audio files in {}", folder.files.len(), dir.display());
    let mut manifest = Manifest::audio("dev.musonic.example.folder", "Folder (example)", "1.0.0");
    manifest.description = Some("Serves the MP3 and FLAC files of a folder.".into());
    manifest.license = Some("CC0-1.0".into());

    let listener = tokio::net::TcpListener::bind(&address).await?;
    println!("listening on http://{address}");
    axum::serve(
        listener,
        reference::router(Arc::new(folder), &token, manifest),
    )
    .await?;
    Ok(())
}

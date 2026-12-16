//! Audio at an HTTP(S) address, read by byte ranges: shared by the providers that relay a file
//! from another server (an OctoFiesta / Subsonic server, a preview…).

use std::{
    fs::File,
    os::unix::fs::FileExt,
    path::Path,
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
};

use anyhow::{Context, Result, bail, ensure};
use async_trait::async_trait;
use bytes::Bytes;
use futures_util::StreamExt;
use reqwest::{StatusCode, header};
use tokio::io::AsyncWriteExt;

use super::{AudioFormat, Quality, RangeFetcher, RemoteAudio};

/// The largest answer kept from a server that ignores `Range` (it sends the whole file): a long
/// FLAC is a few hundred MB. Beyond, the song is refused rather than filling the disk.
pub const MAX_WHOLE: u64 = 512 * 1024 * 1024;

/// Reads ranges with `Range` requests.
struct RangedFetcher {
    http: reqwest::Client,
    url: String,
}

#[async_trait]
impl RangeFetcher for RangedFetcher {
    async fn fetch(&self, start: u64, end: u64) -> Result<Bytes> {
        let res = self
            .http
            .get(&self.url)
            .header(header::RANGE, format!("bytes={start}-{end}"))
            .send()
            .await?;
        ensure!(
            res.status() == StatusCode::PARTIAL_CONTENT,
            "range {start}-{end}: HTTP {}",
            res.status()
        );
        let want = end - start + 1;
        // A server that sends more than asked is refused before its body is read into memory.
        if let Some(n) = res.content_length() {
            ensure!(n == want, "range {start}-{end}: {n} bytes announced");
        }
        let data = res.bytes().await?;
        ensure!(
            data.len() as u64 == want,
            "range {start}-{end}: {} bytes",
            data.len()
        );
        Ok(data)
    }
}

/// `bytes 0-0/12345` → 12345.
fn total_size(content_range: &str) -> Option<u64> {
    content_range.rsplit('/').next()?.trim().parse().ok()
}

/// Reads ranges of a file written once to disk. The file has no name (removed as soon as it is
/// open): the system frees it when the last reader is dropped, and nothing is left behind after
/// a crash.
struct FileFetcher {
    file: Arc<File>,
    size: u64,
}

#[async_trait]
impl RangeFetcher for FileFetcher {
    async fn fetch(&self, start: u64, end: u64) -> Result<Bytes> {
        ensure!(
            start <= end && end < self.size,
            "range {start}-{end} outside 0-{}",
            self.size.saturating_sub(1)
        );
        let file = self.file.clone();
        tokio::task::spawn_blocking(move || {
            let mut buf = vec![0; (end - start + 1) as usize];
            file.read_exact_at(&mut buf, start)?;
            Ok(Bytes::from(buf))
        })
        .await?
    }
}

/// Distinguishes the files of one process (several songs may be written at once).
static NEXT_FILE: AtomicU64 = AtomicU64::new(0);

/// Writes `res`'s body to a nameless file in `dir`, at most `max` bytes, without holding it in
/// memory. Returns the file and its size.
async fn spool(res: reqwest::Response, dir: &Path, max: u64) -> Result<(File, u64)> {
    if let Some(n) = res.content_length() {
        ensure!(n <= max, "audio of {n} bytes without ranges: over {max}");
    }
    let path = dir.join(format!(
        "musonic-whole-{}-{}",
        std::process::id(),
        NEXT_FILE.fetch_add(1, Ordering::Relaxed)
    ));
    let file = tokio::task::spawn_blocking(move || -> Result<File> {
        let file = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create_new(true)
            .open(&path)
            .with_context(|| format!("create {}", path.display()))?;
        // Unlinked at once: freed with its last reader, never left behind.
        std::fs::remove_file(&path)?;
        Ok(file)
    })
    .await??;
    let mut out = tokio::io::BufWriter::with_capacity(256 * 1024, tokio::fs::File::from_std(file));
    let mut size = 0u64;
    let mut body = res.bytes_stream();
    while let Some(chunk) = body.next().await {
        let chunk = chunk.context("audio body")?;
        size += chunk.len() as u64;
        ensure!(size <= max, "audio without ranges: over {max} bytes");
        out.write_all(&chunk).await?;
    }
    out.flush().await?;
    Ok((out.into_inner().into_std().await, size))
}

/// Opens the audio at `url`. A server that answers ranges is read segment by segment; one that
/// does not sends the whole file, written once to a nameless file on disk (at most
/// [`MAX_WHOLE`]) and read from there. `Ok(None)`: no such file there.
pub async fn open_url(
    http: &reqwest::Client,
    url: &str,
    format: AudioFormat,
    quality: Quality,
    whole_dir: &Path,
) -> Result<Option<RemoteAudio>> {
    let res = http
        .get(url)
        .header(header::RANGE, "bytes=0-0")
        .send()
        .await
        .context("audio request")?;
    let status = res.status();
    if status == StatusCode::NOT_FOUND {
        return Ok(None);
    }
    let is_audio = res
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_none_or(|t| !t.starts_with("application/json") && !t.contains("xml"));
    if !is_audio {
        // Subsonic servers answer errors (not found…) as JSON or XML with a 200.
        return Ok(None);
    }
    let (size, fetcher): (u64, Arc<dyn RangeFetcher>) = match status {
        StatusCode::PARTIAL_CONTENT => {
            let size = res
                .headers()
                .get(header::CONTENT_RANGE)
                .and_then(|v| v.to_str().ok())
                .and_then(total_size)
                .context("partial answer without its total size")?;
            (
                size,
                Arc::new(RangedFetcher {
                    http: http.clone(),
                    url: url.to_owned(),
                }),
            )
        }
        s if s.is_success() => {
            let (file, size) = spool(res, whole_dir, MAX_WHOLE).await?;
            (
                size,
                Arc::new(FileFetcher {
                    file: Arc::new(file),
                    size,
                }),
            )
        }
        s => bail!("audio request: HTTP {s}"),
    };
    if size == 0 {
        return Ok(None);
    }
    Ok(Some(RemoteAudio {
        size,
        format,
        quality,
        fetcher,
    }))
}

#[cfg(test)]
mod tests {
    use axum::{Router, body::Body, routing::get};
    use bytes::Bytes;

    use super::{AudioFormat, Quality, open_url, spool, total_size};

    #[test]
    fn reads_the_total_size() {
        assert_eq!(total_size("bytes 0-0/4213"), Some(4213));
        assert_eq!(total_size("bytes 0-0/*"), None);
    }

    /// 600 KB that tell where they are: byte `i` is `i % 251`.
    fn song() -> Vec<u8> {
        (0..600_000u32).map(|i| (i % 251) as u8).collect()
    }

    /// A server that ignores `Range`: `/whole` sends the file with its length, `/chunked`
    /// without (streamed in 100 KB pieces).
    async fn no_range_server() -> String {
        let app = Router::new()
            .route("/whole", get(|| async { song() }))
            .route(
                "/chunked",
                get(|| async {
                    let pieces: Vec<Result<Bytes, std::io::Error>> = song()
                        .chunks(100_000)
                        .map(|c| Ok(Bytes::copy_from_slice(c)))
                        .collect();
                    Body::from_stream(futures_util::stream::iter(pieces))
                }),
            );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        format!("http://{addr}")
    }

    #[tokio::test]
    async fn a_server_without_ranges_is_read_from_disk() {
        let base = no_range_server().await;
        let http = reqwest::Client::new();
        let dir = crate::testing::temp_dir("whole");
        for path in ["/whole", "/chunked"] {
            let audio = open_url(
                &http,
                &format!("{base}{path}"),
                AudioFormat::Mp3,
                Quality::Mp3_320,
                &dir,
            )
            .await
            .unwrap()
            .unwrap();
            assert_eq!(audio.size, 600_000, "{path}");
            let all = song();
            for (start, end) in [(0, 131_071), (131_072, 524_287), (524_288, 599_999)] {
                let got = audio.fetcher.fetch(start, end).await.unwrap();
                assert_eq!(
                    &got[..],
                    &all[start as usize..=end as usize],
                    "{path} {start}-{end}"
                );
            }
            assert!(audio.fetcher.fetch(599_999, 600_000).await.is_err());
            // The file has no name: nothing in the folder even while it is read.
            assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
        }
    }

    #[tokio::test]
    async fn too_big_without_ranges_is_refused() {
        let base = no_range_server().await;
        let http = reqwest::Client::new();
        let dir = crate::testing::temp_dir("spool");
        // Announced too big: refused before anything is written.
        let res = http.get(format!("{base}/whole")).send().await.unwrap();
        let err = spool(res, &dir, 500_000).await.unwrap_err();
        assert!(format!("{err:#}").contains("600000 bytes"), "{err:#}");
        // Not announced: stopped once past the limit.
        let res = http.get(format!("{base}/chunked")).send().await.unwrap();
        assert!(spool(res, &dir, 500_000).await.is_err());
        // Nothing left in the folder either way.
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
    }
}

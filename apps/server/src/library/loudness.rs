//! Volume normalization (issue #27): how loud each file is.
//!
//! ReplayGain tags (or the R128 ones of Opus files) are read with the others by the scanner.
//! A file without them is measured once by ffmpeg (EBU R128), in the background, one file at a
//! time and at the lowest priority: playing music and answering the clients always come first.
//! Files are only read, never written.
//!
//! Every write drops the answers the server keeps ([`crate::subsonic`]), so results are stored
//! by batches.

use std::{
    path::{Path, PathBuf},
    process::Stdio,
    sync::Arc,
    time::{Duration, Instant},
};

use anyhow::{Context, Result, bail};
use rusqlite::{OptionalExtension, Transaction, params};
use tokio::sync::Notify;

use super::read::read_file;
use crate::db::Db;

/// ReplayGain 2 reference level, LUFS.
const REFERENCE: f64 = -18.0;
/// R128 tags aim at -23 LUFS: 5 dB below ReplayGain's.
pub const R128_OFFSET: f64 = 5.0;
/// Below this ffmpeg found nothing to measure (silence).
const SILENCE: f64 = -69.9;
/// Results stored together, or after this long.
const BATCH: usize = 200;
const STORE_EVERY: Duration = Duration::from_secs(600);
/// A file that takes longer is given up (a damaged one can block ffmpeg).
const LONGEST: Duration = Duration::from_secs(900);

/// Values of `track_file.replay_state`.
pub const UNREAD: i64 = 0;
pub const TAGS: i64 = 1;
pub const MEASURED: i64 = 2;
const FAILED: i64 = 3;
const TO_MEASURE: i64 = 4;

/// Gains in dB, peaks where 1.0 is full scale.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Gain {
    pub track_gain: Option<f64>,
    pub track_peak: Option<f64>,
    pub album_gain: Option<f64>,
    pub album_peak: Option<f64>,
}

/// A gain as tags write it: `-7.03 dB`, `+2.1`, `-3,5 dB`. Out of range is a broken tag.
pub fn parse_gain(value: &str) -> Option<f64> {
    let v = value.trim();
    let v = match v.len().checked_sub(2) {
        Some(i) if v.is_char_boundary(i) && v[i..].eq_ignore_ascii_case("db") => &v[..i],
        _ => v,
    };
    v.trim()
        .replace(',', ".")
        .parse()
        .ok()
        .filter(|g: &f64| g.is_finite() && g.abs() <= 60.0)
}

pub fn parse_peak(value: &str) -> Option<f64> {
    value
        .trim()
        .replace(',', ".")
        .parse()
        .ok()
        .filter(|p: &f64| p.is_finite() && *p > 0.0 && *p <= 16.0)
}

struct Pending {
    id: String,
    /// In its music folder.
    rel: String,
    path: PathBuf,
    modified: i64,
}

enum Outcome {
    Tags(Gain),
    Measured { gain: f64, peak: f64 },
    Failed,
    NoTags,
}

/// Starts the background task; it looks for files to handle each time `scanned` is notified.
pub fn start(db: Db, ffmpeg: String, measure: bool, scanned: Arc<Notify>) {
    tokio::spawn(async move {
        loop {
            scanned.notified().await;
            if let Err(e) = run(&db, &ffmpeg, measure).await {
                tracing::warn!("volume normalization: {e:#}");
            }
        }
    });
}

/// Handles every file left to: reads the tags of those scanned by an older server, then measures
/// (when `measure`) those without any.
pub async fn run(db: &Db, ffmpeg: &str, measure: bool) -> Result<()> {
    pass(db, UNREAD, |path| async move {
        tokio::task::spawn_blocking(move || read_file(&path))
            .await
            .ok()
            .and_then(|r| r.ok())
            .and_then(|info| info.replay_gain)
            .map_or(Outcome::NoTags, Outcome::Tags)
    })
    .await?;
    if !measure {
        return Ok(());
    }
    if !available(ffmpeg).await {
        tracing::info!("volume normalization: ffmpeg not found, files without tags stay as is");
        return Ok(());
    }
    let started = Instant::now();
    let done = pass(db, TO_MEASURE, |path| async move {
        match measure_file(ffmpeg, &path).await {
            Ok((gain, peak)) => Outcome::Measured { gain, peak },
            Err(e) => {
                tracing::debug!("volume of {}: {e:#}", path.display());
                Outcome::Failed
            }
        }
    })
    .await?;
    if done > 0 {
        tracing::info!(
            files = done,
            s = started.elapsed().as_secs(),
            "volume of the files measured"
        );
    }
    Ok(())
}

async fn pass<F, Fut>(db: &Db, state: i64, look: F) -> Result<usize>
where
    F: Fn(PathBuf) -> Fut,
    Fut: Future<Output = Outcome>,
{
    let mut done = 0;
    // Once over the files, by path: one that is not there right now (deleted, or its disk gone)
    // is left for after a scan, without holding the ones that follow.
    let mut after = (String::new(), String::new());
    loop {
        let files = pending(db, state, after.clone()).await?;
        if files.is_empty() {
            return Ok(done);
        }
        let mut results = Vec::with_capacity(files.len());
        let started = Instant::now();
        for file in files {
            let path = file.path.clone();
            after = (file.rel.clone(), file.id.clone());
            if !path.is_file() {
                continue;
            }
            let outcome = look(path).await;
            results.push((file, outcome));
            if started.elapsed() > STORE_EVERY {
                break;
            }
        }
        done += results.len();
        if !results.is_empty() {
            store(db, results).await?;
        }
    }
}

/// The next files in this state, after a path (in its folder) and an id.
async fn pending(db: &Db, state: i64, after: (String, String)) -> Result<Vec<Pending>> {
    db.call(move |c| {
        let mut st = c.prepare(
            "SELECT f.id, l.path, f.path, f.modified_at
               FROM track_file f JOIN library l ON l.id = f.library_id
              WHERE f.replay_state = ?1 AND f.missing = 0 AND (f.path, f.id) > (?3, ?4)
              ORDER BY f.path, f.id LIMIT ?2",
        )?;
        let rows = st.query_map(params![state, BATCH as i64, after.0, after.1], |r| {
            let rel: String = r.get(2)?;
            Ok(Pending {
                id: r.get(0)?,
                path: Path::new(&r.get::<_, String>(1)?).join(&rel),
                rel,
                modified: r.get(3)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    })
    .await
}

async fn store(db: &Db, results: Vec<(Pending, Outcome)>) -> Result<()> {
    db.call(move |c| {
        let tx = c.transaction()?;
        let mut albums = std::collections::BTreeSet::new();
        for (file, outcome) in &results {
            let (state, gain) = match outcome {
                Outcome::Tags(g) => (TAGS, *g),
                Outcome::Measured { gain, peak } => (
                    MEASURED,
                    Gain {
                        track_gain: Some(*gain),
                        track_peak: Some(*peak),
                        ..Gain::default()
                    },
                ),
                Outcome::Failed => (FAILED, Gain::default()),
                Outcome::NoTags => (TO_MEASURE, Gain::default()),
            };
            // A file changed meanwhile was read again by the scanner: this result is about the
            // old one.
            tx.execute(
                "UPDATE track_file SET replay_state = ?3, replay_track_gain = ?4,
                     replay_track_peak = ?5, replay_album_gain = ?6, replay_album_peak = ?7
                  WHERE id = ?1 AND modified_at = ?2",
                params![
                    file.id,
                    file.modified,
                    state,
                    gain.track_gain,
                    gain.track_peak,
                    gain.album_gain,
                    gain.album_peak
                ],
            )?;
            if state == MEASURED {
                // None: deleted from the library while it was measured.
                let album: Option<Option<String>> = tx
                    .query_row(
                        "SELECT t.album_id FROM track_file f JOIN track t ON t.id = f.track_id
                          WHERE f.id = ?1",
                        [&file.id],
                        |r| r.get(0),
                    )
                    .optional()?;
                albums.extend(album.flatten());
            }
        }
        for album in &albums {
            measure_album(&tx, album)?;
        }
        Ok(tx.commit()?)
    })
    .await
}

/// The loudness of an album from its files': their mean energy, longer songs counting more.
/// Kept on the measured files only: a tag knows better.
fn measure_album(tx: &Transaction, album: &str) -> Result<()> {
    let files: Vec<(f64, f64, f64)> = tx
        .prepare_cached(
            "SELECT f.replay_track_gain, coalesce(f.replay_track_peak, 1.0), f.duration_ms
               FROM track_file f JOIN track t ON t.id = f.track_id
              WHERE t.album_id = ?1 AND f.missing = 0 AND f.replay_track_gain IS NOT NULL",
        )?
        .query_map([album], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<rusqlite::Result<_>>()?;
    let Some((gain, peak)) = album_gain(&files) else {
        return Ok(());
    };
    tx.prepare_cached(
        "UPDATE track_file SET replay_album_gain = ?2, replay_album_peak = ?3
          WHERE replay_state = 2 AND track_id IN (SELECT id FROM track WHERE album_id = ?1)",
    )?
    .execute(params![album, gain, peak])?;
    Ok(())
}

/// `(gain, peak, length)` of each file → gain and peak of them all.
fn album_gain(files: &[(f64, f64, f64)]) -> Option<(f64, f64)> {
    // A file of unknown length counts as a short one.
    let weight = |ms: f64| ms.max(1000.0);
    let total: f64 = files.iter().map(|f| weight(f.2)).sum();
    if files.is_empty() {
        return None;
    }
    let energy: f64 = files
        .iter()
        .map(|(gain, _, ms)| weight(*ms) * 10f64.powf((REFERENCE - gain) / 10.0))
        .sum::<f64>()
        / total;
    let peak = files.iter().map(|f| f.1).fold(0.0, f64::max);
    Some((round(REFERENCE - 10.0 * energy.log10()), peak))
}

fn round(db: f64) -> f64 {
    (db * 100.0).round() / 100.0
}

async fn available(ffmpeg: &str) -> bool {
    tokio::process::Command::new(ffmpeg)
        .arg("-version")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .await
        .is_ok_and(|s| s.success())
}

/// Gain and peak of a file, by ffmpeg's `ebur128` filter.
async fn measure_file(ffmpeg: &str, path: &Path) -> Result<(f64, f64)> {
    let mut cmd = tokio::process::Command::new(ffmpeg);
    cmd.args(["-hide_banner", "-nostats", "-threads", "1", "-i"])
        .arg(path)
        .args(["-map", "0:a:0", "-af"])
        // One line per 100 ms otherwise.
        .arg("ebur128=peak=sample:framelog=verbose")
        .args(["-f", "null", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    // SAFETY: `setpriority` is async-signal-safe and touches nothing of the parent.
    #[cfg(unix)]
    unsafe {
        cmd.pre_exec(|| {
            // Refused or not, the file is measured.
            libc::setpriority(libc::PRIO_PROCESS, 0, 19);
            Ok(())
        });
    }
    let out = tokio::time::timeout(LONGEST, cmd.output())
        .await
        .context("too long")??;
    if !out.status.success() {
        bail!("ffmpeg failed ({})", out.status);
    }
    summary(&String::from_utf8_lossy(&out.stderr)).context("no loudness in ffmpeg's answer")
}

/// Reads the summary at the end: `I: -9.3 LUFS` and `Peak: -0.1 dBFS`.
fn summary(log: &str) -> Option<(f64, f64)> {
    let end = &log[log.rfind("Summary:")?..];
    let value = |name: &str, unit: &str| -> Option<f64> {
        end.lines().find_map(|l| {
            l.trim()
                .strip_prefix(name)?
                .strip_suffix(unit)?
                .trim()
                .parse()
                .ok()
        })
    };
    let loudness = value("I:", "LUFS").filter(|l| *l > SILENCE)?;
    let peak = value("Peak:", "dBFS").map_or(1.0, |db| 10f64.powf(db / 20.0));
    Some((round(REFERENCE - loudness), (peak * 1e4).round() / 1e4))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_gains_and_peaks() {
        assert_eq!(parse_gain("-7.03 dB"), Some(-7.03));
        assert_eq!(parse_gain("+2,5DB"), Some(2.5));
        assert_eq!(parse_gain(" 0 "), Some(0.0));
        assert_eq!(parse_gain("NaN"), None);
        assert_eq!(parse_gain("-900 dB"), None);
        assert_eq!(parse_gain("é"), None);
        assert_eq!(parse_peak("0.988"), Some(0.988));
        assert_eq!(parse_peak("0"), None);
    }

    #[test]
    fn reads_the_summary() {
        let log = "[Parsed_ebur128_0 @ 0x1] Summary:\n\n  Integrated loudness:\n    I:          -9.3 LUFS\n    Threshold: -19.5 LUFS\n\n  Loudness range:\n    LRA:         5.0 LU\n\n  Sample peak:\n    Peak:       -6.0 dBFS\n";
        assert_eq!(summary(log), Some((-8.7, 0.5012)));
        assert_eq!(summary(&log.replace("-9.3", "-70.0")), None, "silence");
        assert_eq!(summary("no such file"), None);
    }

    #[test]
    fn album_is_the_mean_energy() {
        let same = album_gain(&[(-8.0, 0.9, 1e5), (-8.0, 1.0, 2e5)]).unwrap();
        assert_eq!(same, (-8.0, 1.0));
        let (gain, _) = album_gain(&[(-10.0, 1.0, 1e5), (0.0, 0.2, 1e5)]).unwrap();
        assert!((-7.5..=-7.3).contains(&gain), "the loud song leads: {gain}");
        assert_eq!(album_gain(&[]), None);
    }

    #[tokio::test]
    async fn a_file_deleted_while_measured_does_not_lose_the_others() {
        let db = Db::memory().unwrap();
        let gone = Pending {
            id: "gone".into(),
            rel: "x".into(),
            path: "x".into(),
            modified: 1,
        };
        let measured = Outcome::Measured {
            gain: -8.0,
            peak: 1.0,
        };
        store(&db, vec![(gone, measured)]).await.unwrap();
    }
}

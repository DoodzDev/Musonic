//! Keeps the library up to date: a scan at start-up, then a quick scan after changes in the music
//! folders (grouped over a few seconds), on a schedule, or when asked. Scans never overlap.

use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex, mpsc},
    time::Duration,
};

use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use tokio::sync::Notify;

use super::scanner::{ScanStats, Scanner};

/// Changes are grouped over this delay before a scan starts.
const DEBOUNCE: Duration = Duration::from_secs(5);

#[derive(Debug, Default, Clone, Serialize)]
pub struct ScanStatus {
    pub scanning: bool,
    pub last: Option<ScanStats>,
}

/// Handle to the background scanning task.
#[derive(Clone)]
pub struct LibraryService {
    wake: Arc<Notify>,
    full: Arc<Mutex<bool>>,
    status: Arc<Mutex<ScanStatus>>,
    scanned: Arc<Notify>,
    /// The music folders, the main one first.
    roots: Arc<Vec<PathBuf>>,
}

impl LibraryService {
    /// Starts the task, one scanner per music folder. `interval`: periodic scan (`None` = only start-up, changes and requests).
    pub fn start(scanners: Vec<Scanner>, interval: Option<Duration>) -> Self {
        let service = Self {
            wake: Arc::new(Notify::new()),
            full: Arc::new(Mutex::new(false)),
            status: Arc::new(Mutex::new(ScanStatus::default())),
            scanned: Arc::new(Notify::new()),
            roots: Arc::new(scanners.iter().map(|s| s.root().to_owned()).collect()),
        };

        let this = service.clone();
        tokio::spawn(async move {
            // Watching every folder takes a while on a large library: done here, so the server
            // answers meanwhile; before the first scan, so no change is missed.
            // A watcher lives as long as its folder can be reached.
            let mut watchers: Vec<Option<RecommendedWatcher>> = Vec::new();
            for scanner in &scanners {
                watchers.push(watch_folder(scanner.root(), &this.wake).await);
            }
            loop {
                let full =
                    std::mem::take(&mut *this.full.lock().unwrap_or_else(|e| e.into_inner()));
                this.set(|s| s.scanning = true);
                let mut total: Option<ScanStats> = None;
                for (scanner, watcher) in scanners.iter().zip(&mut watchers) {
                    match scanner.scan(full).await {
                        Ok(stats) => {
                            // A disk mounted again is another file system: watched anew.
                            if !stats.offline.is_empty() {
                                *watcher = None;
                            } else if watcher.is_none() {
                                *watcher = watch_folder(scanner.root(), &this.wake).await;
                            }
                            total.get_or_insert_default().add(stats);
                        }
                        Err(e) => {
                            tracing::error!("scan of {} failed: {e:#}", scanner.root().display())
                        }
                    }
                }
                this.set(|s| {
                    s.scanning = false;
                    if total.is_some() {
                        s.last = total;
                    }
                });
                this.scanned.notify_one();
                match interval {
                    Some(every) => {
                        let _ = tokio::time::timeout(every, this.wake.notified()).await;
                    }
                    None => this.wake.notified().await,
                }
            }
        });
        service
    }

    /// Notified after each scan.
    pub fn scanned(&self) -> Arc<Notify> {
        self.scanned.clone()
    }

    fn set(&self, f: impl FnOnce(&mut ScanStatus)) {
        f(&mut self.status.lock().unwrap_or_else(|e| e.into_inner()));
    }

    /// Asks for a scan (full = read every file again).
    pub fn request(&self, full: bool) {
        if full {
            *self.full.lock().unwrap_or_else(|e| e.into_inner()) = true;
        }
        self.wake.notify_one();
    }

    pub fn roots(&self) -> &[PathBuf] {
        &self.roots
    }

    pub fn status(&self) -> ScanStatus {
        self.status
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }
}

/// Whether an event changes the library. Opening or reading a file (a scan, a stream, a
/// cover) does not: counting it would make every scan start the next one.
fn is_change(kind: &EventKind) -> bool {
    !matches!(kind, EventKind::Access(_))
}

/// Watches a music folder, away from the async threads; `None` if it cannot be watched.
async fn watch_folder(root: &Path, wake: &Arc<Notify>) -> Option<RecommendedWatcher> {
    let (watched, wake) = (root.to_owned(), wake.clone());
    tokio::task::spawn_blocking(move || watch(&watched, wake, DEBOUNCE))
        .await
        .map_err(|e| notify::Error::generic(&e.to_string()))
        .and_then(|r| r)
        .inspect_err(|e| {
            tracing::warn!(
                "cannot watch {}: {e}; relying on scheduled scans",
                root.display()
            )
        })
        .ok()
}

/// Watches `root`; `wake` is notified once changes have stopped for `quiet`.
fn watch(root: &Path, wake: Arc<Notify>, quiet: Duration) -> notify::Result<RecommendedWatcher> {
    let (tx, rx) = mpsc::channel::<()>();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if res.is_ok_and(|e| is_change(&e.kind)) {
            let _ = tx.send(());
        }
    })?;
    watcher.watch(root, RecursiveMode::Recursive)?;
    // Ends with the watcher (the sender goes away with it).
    std::thread::spawn(move || {
        while rx.recv().is_ok() {
            while rx.recv_timeout(quiet).is_ok() {}
            wake.notify_one();
        }
    });
    Ok(watcher)
}

// inotify ignores reads; macOS FSEvents reports some: Linux only.
#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;

    #[tokio::test]
    async fn reading_files_does_not_wake_changes_do() {
        let root = crate::testing::temp_dir("watch");
        std::fs::write(root.join("a.txt"), "x").unwrap();
        let wake = Arc::new(Notify::new());
        let _w = watch(&root, wake.clone(), Duration::from_millis(100)).unwrap();
        let woken = |ms| tokio::time::timeout(Duration::from_millis(ms), wake.notified());

        let _ = std::fs::read(root.join("a.txt")).unwrap();
        let _ = std::fs::read_dir(&root).unwrap().count();
        assert!(woken(500).await.is_err(), "a read is not a change");

        std::fs::write(root.join("b.txt"), "y").unwrap();
        assert!(woken(2000).await.is_ok(), "a new file is");
        let _ = std::fs::remove_dir_all(&root);
    }
}

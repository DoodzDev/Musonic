//! Benchmark of ADR-030, step 1: the same provider built into the server, then behind the HTTP
//! extension protocol, on the same machine.
//!
//! Measures what the server waits for before the first audio of a track never played: `open`
//! (resolve) plus the first 1 MiB segment. The provider serves a file from memory, so all that
//! is left is the cost of the protocol itself. Criterion: under 5 ms of overhead at the p95.
//!
//! ```sh
//! cargo run --release --example extension_bench [-- <opens per run> [<first read, KiB>]]
//! ```

use std::{
    sync::Arc,
    time::{Duration, Instant},
};

use musonic_server::providers::{
    AudioFormat, AudioProvider, MemoryProvider, Quality, TrackQuery,
    extension::{HttpExtension, Manifest, reference},
};

const SEGMENT: u64 = 1024 * 1024;

/// Bytes read before the first audio (the server reads a whole segment today).
static FIRST: std::sync::OnceLock<u64> = std::sync::OnceLock::new();
const FILE: usize = 8 * 1024 * 1024;

fn track() -> TrackQuery {
    TrackQuery {
        provider_id: Some("bench".into()),
        title: "Bench".into(),
        artists: vec!["Musonic".into()],
        album: Some("Bench".into()),
        isrc: Some("XX0000000000".into()),
        duration: 210,
    }
}

/// Resolve + first segment, as the server does before the first audio.
async fn first_audio(provider: &dyn AudioProvider) -> Duration {
    let start = Instant::now();
    let audio = provider
        .open(&track(), Quality::Flac)
        .await
        .unwrap()
        .expect("found");
    let first = *FIRST.get().unwrap();
    let data = audio.fetcher.fetch(0, first - 1).await.unwrap();
    let took = start.elapsed();
    assert_eq!(data.len() as u64, first);
    took
}

/// One segment in the middle of the file, the session already open (seeking, reading on).
async fn next_segment(provider: &dyn AudioProvider, n: usize) -> Vec<Duration> {
    let audio = provider
        .open(&track(), Quality::Flac)
        .await
        .unwrap()
        .unwrap();
    let mut out = Vec::with_capacity(n);
    for i in 0..n {
        let start = (i as u64 % 7 + 1) * SEGMENT;
        let t = Instant::now();
        let data = audio
            .fetcher
            .fetch(start, start + SEGMENT - 1)
            .await
            .unwrap();
        out.push(t.elapsed());
        assert_eq!(data.len() as u64, SEGMENT);
    }
    out
}

/// `total` opens spread over `concurrency` tasks.
async fn run(
    make: Arc<dyn Fn() -> Arc<dyn AudioProvider> + Send + Sync>,
    total: usize,
    concurrency: usize,
) -> Vec<Duration> {
    let mut tasks = Vec::new();
    for _ in 0..concurrency {
        let make = make.clone();
        let n = total / concurrency;
        tasks.push(tokio::spawn(async move {
            let mut out = Vec::with_capacity(n);
            for _ in 0..n {
                let provider = make();
                out.push(first_audio(provider.as_ref()).await);
            }
            out
        }));
    }
    let mut all = Vec::new();
    for t in tasks {
        all.extend(t.await.unwrap());
    }
    all
}

fn pct(sorted: &[Duration], p: f64) -> f64 {
    let i = ((sorted.len() as f64 - 1.0) * p).round() as usize;
    sorted[i].as_secs_f64() * 1000.0
}

fn stats(mut d: Vec<Duration>) -> (f64, f64, f64) {
    d.sort();
    (pct(&d, 0.50), pct(&d, 0.95), pct(&d, 0.99))
}

#[tokio::main]
async fn main() {
    let total: usize = std::env::args()
        .nth(1)
        .and_then(|a| a.parse().ok())
        .unwrap_or(1000);
    let first_kib: u64 = std::env::args()
        .nth(2)
        .and_then(|a| a.parse().ok())
        .unwrap_or(1024);
    FIRST.set(first_kib * 1024).unwrap();
    let data: Vec<u8> = (0..FILE).map(|i| (i % 251) as u8).collect();
    let inner: Arc<dyn AudioProvider> =
        Arc::new(MemoryProvider::default().with("bench", data, AudioFormat::Flac, Quality::Flac));

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let manifest = Manifest::audio("dev.musonic.bench", "Bench", "1");
    let router = reference::router(inner.clone(), "bench-token", manifest);
    tokio::spawn(async move { axum::serve(listener, router).await });

    let warm: Arc<dyn AudioProvider> =
        Arc::new(HttpExtension::connect(&base, "bench-token").await.unwrap());
    // Warm-up: connections, allocator, caches.
    for _ in 0..50 {
        first_audio(inner.as_ref()).await;
        first_audio(warm.as_ref()).await;
    }

    println!(
        "{} opens per run, resolve + first {} KiB, {} CPU threads\n",
        total,
        first_kib,
        std::thread::available_parallelism().map_or(0, |n| n.get())
    );
    println!(
        "{:<44} {:>9} {:>9} {:>9}",
        "mode", "p50 ms", "p95 ms", "p99 ms"
    );
    let line = |name: String, (p50, p95, p99): (f64, f64, f64)| {
        println!("{name:<44} {p50:>9.3} {p95:>9.3} {p99:>9.3}");
    };
    for concurrency in [1, 5, 20] {
        let i = inner.clone();
        let built_in = stats(run(Arc::new(move || i.clone()), total, concurrency).await);
        let w = warm.clone();
        let ext_warm = stats(run(Arc::new(move || w.clone()), total, concurrency).await);
        let cold: Arc<dyn AudioProvider> = Arc::new(
            HttpExtension::without_connection_reuse(&base, "bench-token")
                .await
                .unwrap(),
        );
        let ext_cold = stats(run(Arc::new(move || cold.clone()), total, concurrency).await);
        line(format!("built in, concurrency {concurrency}"), built_in);
        line(
            format!("extension, warm connection, conc. {concurrency}"),
            ext_warm,
        );
        line(
            format!("extension, new connection, conc. {concurrency}"),
            ext_cold,
        );
        println!(
            "  -> overhead at p95: {:.3} ms warm, {:.3} ms new connection\n",
            ext_warm.1 - built_in.1,
            ext_cold.1 - built_in.1
        );
    }

    let seg_in = stats(next_segment(inner.as_ref(), total).await);
    let seg_ext = stats(next_segment(warm.as_ref(), total).await);
    line("next segment, built in".into(), seg_in);
    line("next segment, extension".into(), seg_ext);
    println!("  -> overhead at p95: {:.3} ms", seg_ext.1 - seg_in.1);
}

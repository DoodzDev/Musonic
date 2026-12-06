//! The example extension (`examples/wasm-extension`, built into `tests/fixtures`) run for real.

use super::*;

const EXAMPLE: &[u8] = include_bytes!("../../../tests/fixtures/example-extension.wasm");
const MANIFEST: &[u8] = include_bytes!("../../../examples/wasm-extension/manifest.json");

fn query(id: &str) -> TrackQuery {
    TrackQuery {
        provider_id: Some(id.into()),
        title: "x".into(),
        ..Default::default()
    }
}

fn key(k: &str) -> Vec<(String, String)> {
    vec![("access-key".into(), k.into())]
}

/// The example, loaded and given its access key.
fn example(rt: &Arc<WasmRuntime>) -> WasmExtension {
    let ext = rt
        .load(&read_package(&pack(MANIFEST, EXAMPLE).unwrap()).unwrap())
        .unwrap();
    ext.set_settings(key("letmein"));
    ext
}

fn runtime() -> (Arc<WasmRuntime>, PathBuf) {
    let dir = std::env::temp_dir().join(format!("musonic-wasm-{}", uuid::Uuid::new_v4()));
    (WasmRuntime::new(dir.clone()).unwrap(), dir)
}

#[test]
fn a_package_holds_a_manifest_and_a_component() {
    let bytes = pack(MANIFEST, EXAMPLE).unwrap();
    let p = read_package(&bytes).unwrap();
    assert_eq!(p.manifest.id, "dev.musonic.example.generated");
    assert_eq!(p.manifest.permissions.unwrap().network, vec!["example.org"]);
    assert_eq!(p.component, EXAMPLE);
}

#[test]
fn bad_packages_are_refused() {
    use std::io::Write;
    let zip_of = |files: &[(&str, &[u8])]| {
        let mut z = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        for (name, data) in files {
            z.start_file(*name, zip::write::SimpleFileOptions::default())
                .unwrap();
            z.write_all(data).unwrap();
        }
        z.finish().unwrap().into_inner()
    };
    let cases: [(&str, Vec<u8>); 5] = [
        ("not a zip", b"hello".to_vec()),
        ("no component", zip_of(&[("manifest.json", MANIFEST)])),
        ("no manifest", zip_of(&[("extension.wasm", EXAMPLE)])),
        (
            "extra file",
            zip_of(&[
                ("manifest.json", MANIFEST),
                ("extension.wasm", EXAMPLE),
                ("run.sh", b"x"),
            ]),
        ),
        (
            "not wasm",
            zip_of(&[("manifest.json", MANIFEST), ("extension.wasm", b"ELF....")]),
        ),
    ];
    for (what, bytes) in cases {
        assert!(read_package(&bytes).is_err(), "{what} accepted");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_example_serves_exact_ranges() {
    let (rt, dir) = runtime();
    let ext = example(&rt);
    assert_eq!(ext.id(), "extension:dev.musonic.example.generated");
    assert_eq!(ext.namespace(), Some("example"));
    assert!(!ext.imports());

    let audio = ext
        .open(&query("tone-300"), Quality::Flac)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(audio.size, 300 * 1024);
    assert_eq!(audio.quality, Quality::Mp3_320);
    let first = audio.fetcher.fetch(0, 131_071).await.unwrap();
    assert_eq!(first.len(), 131_072);
    let again = audio.fetcher.fetch(0, 131_071).await.unwrap();
    assert_eq!(first, again);
    let last = audio.fetcher.fetch(262_144, 307_199).await.unwrap();
    assert_eq!(last.len(), 307_200 - 262_144);
    assert!(
        audio.fetcher.fetch(0, 400_000).await.is_err(),
        "past the end"
    );

    // Several reads at a time, served by several instances.
    let reads = (0..6u64).map(|i| {
        let f = audio.fetcher.clone();
        tokio::spawn(async move { f.fetch(i * 4096, i * 4096 + 4095).await.unwrap().len() })
    });
    for r in reads {
        assert_eq!(r.await.unwrap(), 4096);
    }

    assert!(
        ext.open(&query("unknown"), Quality::Flac)
            .await
            .unwrap()
            .is_none()
    );
    let lower = ext
        .open(&query("tone-1"), Quality::Mp3_128)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(lower.quality, Quality::Mp3_128);
    assert_eq!(ext.latency().2, 3);
    std::fs::remove_dir_all(dir).unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn errors_and_the_network_rule() {
    let (rt, dir) = runtime();
    let ext = rt
        .load(&read_package(&pack(MANIFEST, EXAMPLE).unwrap()).unwrap())
        .unwrap();
    // No key yet: its account « expired ».
    let expired = ext
        .open(&query("tone-1"), Quality::Flac)
        .await
        .err()
        .unwrap();
    assert!(expired.is::<CredentialsExpired>(), "{expired:#}");
    // A domain the manifest does not declare: refused by the server, nothing leaves.
    let before = DENIED.load(std::sync::atomic::Ordering::Relaxed);
    let denied = ext
        .open(&query("network-check"), Quality::Flac)
        .await
        .err()
        .unwrap();
    let text = format!("{denied:#}");
    assert!(
        text.contains("refused") && !text.contains("went through"),
        "{text}"
    );
    assert!(
        DENIED.load(std::sync::atomic::Ordering::Relaxed) > before,
        "the server did not refuse it"
    );
    std::fs::remove_dir_all(dir).unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn compiled_code_is_kept_and_reused() {
    let (rt, dir) = runtime();
    let package = read_package(&pack(MANIFEST, EXAMPLE).unwrap()).unwrap();
    rt.load(&package).unwrap();
    let cached: Vec<_> = std::fs::read_dir(&dir)
        .unwrap()
        .flatten()
        .map(|e| e.file_name())
        .collect();
    assert_eq!(cached.len(), 1, "{cached:?}");
    let started = Instant::now();
    let ext = rt.load(&package).unwrap();
    ext.set_settings(key("letmein"));
    assert!(
        started.elapsed() < Duration::from_millis(500),
        "loaded from the cache"
    );
    assert!(
        ext.open(&query("tone-2"), Quality::Flac)
            .await
            .unwrap()
            .is_some()
    );
    rt.forget(&package.manifest.id);
    assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
    std::fs::remove_dir_all(dir).unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn settings_are_checked_and_reach_every_instance() {
    use super::super::extension::Probe;
    let (rt, dir) = runtime();
    let ext = rt
        .load(&read_package(&pack(MANIFEST, EXAMPLE).unwrap()).unwrap())
        .unwrap();
    assert!(matches!(
        ext.status("en").await,
        Probe::CredentialsExpired(_)
    ));
    // Its messages follow the language asked.
    match ext.status("fr-FR").await {
        Probe::CredentialsExpired(m) => assert!(m.contains("clé d'accès"), "{m}"),
        other => panic!("{other:?}"),
    }

    let refused = ext
        .configure(key("guess"), "en")
        .await
        .unwrap()
        .unwrap_err();
    assert_eq!(refused[0].key, "access-key");
    assert_eq!(refused[0].message, "refused: type letmein");
    let refused = ext
        .configure(key("guess"), "fr")
        .await
        .unwrap()
        .unwrap_err();
    assert_eq!(refused[0].message, "refusée : tapez letmein");
    assert!(
        matches!(ext.status("").await, Probe::CredentialsExpired(_)),
        "refused values are not kept"
    );

    ext.configure(key("letmein"), "en").await.unwrap().unwrap();
    assert_eq!(ext.status("en").await, Probe::Ok);
    // Several instances at once: each one got the key.
    let opens = (0..6).map(|_| {
        let e = ext.clone();
        tokio::spawn(async move {
            e.open(&query("tone-4"), Quality::Flac)
                .await
                .unwrap()
                .unwrap()
                .quality
        })
    });
    for q in opens {
        assert_eq!(q.await.unwrap(), Quality::Mp3_320);
    }
    // A select field: the new value reaches the instances already in the pool.
    let mut v = key("letmein");
    v.push(("quality".into(), "128".into()));
    ext.configure(v, "en").await.unwrap().unwrap();
    for _ in 0..8 {
        let a = ext
            .open(&query("tone-4"), Quality::Flac)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(a.quality, Quality::Mp3_128);
    }
    std::fs::remove_dir_all(dir).unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn playlists_are_read() {
    let (rt, dir) = runtime();
    let ext = example(&rt);
    assert!(ext.reads_playlist("https://example.org/playlist/3?si=1"));
    assert!(!ext.reads_playlist("https://example.org/album/3"));
    let p = ext
        .read_playlist("https://example.org/playlist/3?si=1")
        .await
        .unwrap();
    assert_eq!(p.name, "Example playlist 3");
    assert_eq!(p.tracks.len(), 3);
    assert_eq!(p.tracks[2].title, "Tone 3");
    assert_eq!(p.tracks[2].duration, 63);
    assert!(!p.truncated);
    assert!(
        ext.read_playlist("https://other.org/playlist/3")
            .await
            .is_err()
    );
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn the_manifest_must_match_the_exports() {
    let (rt, dir) = runtime();
    let mut m: serde_json::Value = serde_json::from_slice(MANIFEST).unwrap();
    // Declaring less than it exports is fine: the rest is not used.
    m["capabilities"] = serde_json::json!(["audio.resolve"]);
    m.as_object_mut().unwrap().remove("settings");
    let ext = rt
        .load(&read_package(&pack(&serde_json::to_vec(&m).unwrap(), EXAMPLE).unwrap()).unwrap())
        .unwrap();
    assert!(ext.serves_audio());
    assert!(!ext.reads_playlist("https://example.org/playlist/3"));
    // A component that is not a Musonic extension at all.
    let not_ours = wat_component();
    let err = rt.load(&Package {
        manifest: read_package(&pack(MANIFEST, EXAMPLE).unwrap())
            .unwrap()
            .manifest,
        component: not_ours,
    });
    assert!(err.is_err());
    std::fs::remove_dir_all(dir).unwrap();
}

/// The smallest valid component, exporting nothing.
fn wat_component() -> Vec<u8> {
    // (component) in binary form: magic, version 0x0d, layer 1.
    vec![0x00, 0x61, 0x73, 0x6d, 0x0d, 0x00, 0x01, 0x00]
}

#[tokio::test(flavor = "multi_thread")]
async fn the_pool_keeps_a_few_instances() {
    let (rt, dir) = runtime();
    let ext = example(&rt);
    let opens = (0..12).map(|_| {
        let e = ext.clone();
        tokio::spawn(async move {
            e.open(&query("tone-64"), Quality::Flac)
                .await
                .unwrap()
                .unwrap()
        })
    });
    for o in opens {
        let a = o.await.unwrap();
        assert_eq!(a.fetcher.fetch(0, 65535).await.unwrap().len(), 65536);
    }
    let kept = lock(&ext.inner.free).len();
    assert!((1..=POOL).contains(&kept), "{kept} kept");
    assert!(ext.memory() > 0 && ext.memory() <= POOL * KEEP_BELOW);
    std::fs::remove_dir_all(dir).unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn new_instances_are_warmed_up_before_going_back() {
    let (rt, dir) = runtime();
    let ext = example(&rt);
    let a = ext
        .open(&query("tone-64"), Quality::Flac)
        .await
        .unwrap()
        .unwrap();
    a.fetcher.fetch(0, 65535).await.unwrap();
    // Given back after their status, in the background.
    for _ in 0..100 {
        if !lock(&ext.inner.free).is_empty() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    let free = lock(&ext.inner.free);
    assert!(!free.is_empty());
    assert!(free.iter().all(|i| i.warm));
    drop(free);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn compiled_files_belong_to_their_extension_only() {
    assert_eq!(
        cache_owner("dev.x-0123456789abcdef-0123456789abcdef.cwasm"),
        Some("dev.x")
    );
    assert_eq!(
        cache_owner("dev.x-deezer-0123456789abcdef-0123456789abcdef.cwasm"),
        Some("dev.x-deezer")
    );
    assert_eq!(cache_owner("dev.x.tmp"), None);
}

#[test]
fn old_compiled_code_is_pruned() {
    let (rt, dir) = runtime();
    let package = read_package(&pack(MANIFEST, EXAMPLE).unwrap()).unwrap();
    rt.load(&package).unwrap();
    let id = package.manifest.id.clone();
    let stale = dir.join(format!("{id}-ffffffffffffffff-ffffffffffffffff.cwasm"));
    let other = dir.join(format!(
        "{id}-other-ffffffffffffffff-ffffffffffffffff.cwasm"
    ));
    std::fs::write(&stale, b"old").unwrap();
    std::fs::write(&other, b"another extension").unwrap();
    rt.prune(&id, &[&package]);
    assert!(!stale.exists());
    assert!(
        other.exists(),
        "an id that starts the same is another extension"
    );
    assert!(dir.join(rt.key(&package)).exists());
    rt.forget(&id);
    assert!(!dir.join(rt.key(&package)).exists());
    assert!(other.exists());
    std::fs::remove_dir_all(dir).unwrap();
}

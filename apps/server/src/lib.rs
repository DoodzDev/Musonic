//! Musonic Server: a music library server for the Musonic apps and any Subsonic client.
//!
//! One canonical id per track, whether the track is a file in the library or only known from
//! an online catalog; audio the library does not have comes from pluggable
//! [`providers`]. A binary starts the server with [`run`], adding its own providers through
//! [`Extensions`].

pub mod api;
pub mod config;
pub mod connect;
pub mod db;
pub mod events;
pub mod extension_registry;
pub mod ids;
pub mod jam;
pub mod journal;
pub mod library;
pub mod logs;
pub mod matcher;
pub mod metrics;
pub mod model;
pub mod online;
pub mod playlist_import;
pub mod podcasts;
pub mod providers;
pub mod remote;
pub mod scrobbling;
pub mod server;
pub mod settings;
pub mod stats;
pub mod stream;
pub mod subsonic;
pub mod users;
pub mod webapp;

#[cfg(test)]
mod testing;

use std::{net::SocketAddr, sync::Arc, time::Duration};

use anyhow::{Context, Result};

use crate::{
    config::Config,
    db::Db,
    library::{LibraryService, ScanStats, Scanner},
    providers::AudioProvider,
    users::{Users, secret::SecretBox},
};

/// What a binary adds on top of the server.
#[derive(Default)]
pub struct Extensions {
    pub providers: Vec<Arc<dyn AudioProvider>>,
    /// Services playlists can be imported from, besides Deezer (ADR-020).
    pub playlist_sources: Vec<Arc<dyn playlist_import::PlaylistSource>>,
}

/// The command line of a server binary, `extensions` giving its own providers:
/// `<binary>` serves; `<binary> scan [--full]` scans the library once and prints what it did;
/// `<binary> user add <name> [--admin]` creates an account (password from `MUSONIC_PASSWORD`
/// or typed in); `<binary> import-navidrome <navidrome.db> [--replace-playlists] [--new-ids]`
/// imports playlists, likes and plays from a copy of a Navidrome database (see
/// [`library::navidrome`]); `<binary> extension check <address> …` checks an extension against
/// protocol v1 (token from `MUSONIC_EXTENSION_TOKEN`, see [`providers::extension`]).
pub async fn cli(extensions: impl FnOnce(&Config) -> Result<Extensions>) -> Result<()> {
    init_tracing();
    let config = Config::load()?;
    server::set_trusted_proxies(config.trusted_proxies.as_deref())?;
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("scan") => {
            let full = args.iter().any(|a| a == "--full");
            let stats = scan_once(config, full).await?;
            println!("{}", serde_json::to_string_pretty(&stats)?);
            Ok(())
        }
        Some("user") if args.get(1).map(String::as_str) == Some("add") => {
            let name = args
                .get(2)
                .filter(|n| !n.starts_with("--"))
                .ok_or_else(|| anyhow::anyhow!("usage: user add <name> [--admin]"))?;
            add_user(config, name, args.iter().any(|a| a == "--admin")).await
        }
        Some("import-navidrome") => {
            let path = args
                .get(1)
                .filter(|p| !p.starts_with("--"))
                .ok_or_else(|| {
                    anyhow::anyhow!(
                        "usage: import-navidrome <navidrome.db> [--replace-playlists] [--new-ids]"
                    )
                })?;
            let opts = library::navidrome::NavidromeOptions {
                keep_ids: !args.iter().any(|a| a == "--new-ids"),
                replace_playlists: args.iter().any(|a| a == "--replace-playlists"),
            };
            let report = import_navidrome(config, path.into(), opts).await?;
            println!("{}", serde_json::to_string_pretty(&report)?);
            Ok(())
        }
        Some("extension") if args.get(1).map(String::as_str) == Some("check") => {
            if args.get(2).is_some_and(|a| a.ends_with(".musonic")) {
                extension_check_file(&args[2..]).await
            } else {
                extension_check(&args[2..]).await
            }
        }
        Some("restore") => {
            let from = args
                .get(1)
                .ok_or_else(|| anyhow::anyhow!("usage: restore <backup.db>"))?;
            restore_backup(&config, std::path::Path::new(from)).await
        }
        Some("extension") if args.get(1).map(String::as_str) == Some("pack") => {
            extension_pack(&args[2..])
        }
        Some(other) => {
            anyhow::bail!(
                "unknown command {other:?} (expected: scan [--full], user add <name> [--admin], \
                 import-navidrome <navidrome.db>, restore <backup.db>, extension check <address | file.musonic>, \
                 extension pack <manifest.json> <extension.wasm> [-o <file.musonic>])"
            )
        }
        None => {
            let ext = extensions(&config)?;
            run(config, ext).await
        }
    }
}

/// `restore <backup.db>`: puts a backup (`<data>/backups/musonic-<date>.db`) in place of the
/// database, the server being stopped. Refused while a server answers on this configuration's
/// address (same machine or container only: stop the server first in any case).
async fn restore_backup(config: &Config, from: &std::path::Path) -> Result<()> {
    let mut probe = config.bind;
    if probe.ip().is_unspecified() {
        probe.set_ip(std::net::Ipv4Addr::LOCALHOST.into());
    }
    let answering = tokio::time::timeout(
        Duration::from_secs(1),
        tokio::net::TcpStream::connect(probe),
    )
    .await
    .is_ok_and(|c| c.is_ok());
    anyhow::ensure!(
        !answering,
        "a server answers on {probe}: stop it before restoring"
    );
    let to = config.data_dir.join("musonic.db");
    let (from, dest) = (from.to_owned(), to.clone());
    let saved = tokio::task::spawn_blocking(move || db::restore(&from, &dest)).await??;
    println!("restored {} (checked)", to.display());
    if let Some(saved) = saved {
        println!("the previous database is kept as {}", saved.display());
    }
    println!(
        "start the server. Its secret key (secret.key or MUSONIC_SECRET_KEY) must be the one in \
         use when the backup was made, else the saved connections (scrobbling, extensions) \
         must be entered again"
    );
    Ok(())
}

const EXTENSION_CHECK_USAGE: &str = "usage: extension check <address> \
    (--provider-id <id> | --title <title> [--artist <artist>]...) [--album <album>] \
    [--isrc <isrc>] [--duration <seconds>]; the token is read from MUSONIC_EXTENSION_TOKEN";

/// `extension check`: runs [`providers::extension::check_http`] and prints the report.
async fn extension_check(args: &[String]) -> Result<()> {
    let address = args
        .first()
        .filter(|a| !a.starts_with("--"))
        .ok_or_else(|| anyhow::anyhow!(EXTENSION_CHECK_USAGE))?;
    let mut track = providers::TrackQuery::default();
    let mut rest = args[1..].iter();
    while let Some(flag) = rest.next() {
        let value = rest
            .next()
            .ok_or_else(|| anyhow::anyhow!("{flag} needs a value; {EXTENSION_CHECK_USAGE}"))?
            .clone();
        match flag.as_str() {
            "--provider-id" => track.provider_id = Some(value),
            "--title" => track.title = value,
            "--artist" => track.artists.push(value),
            "--album" => track.album = Some(value),
            "--isrc" => track.isrc = Some(value),
            "--duration" => track.duration = value.parse().context("--duration: seconds")?,
            _ => anyhow::bail!("unknown option {flag}; {EXTENSION_CHECK_USAGE}"),
        }
    }
    anyhow::ensure!(
        track.provider_id.is_some() || !track.title.is_empty(),
        "{EXTENSION_CHECK_USAGE}"
    );
    let token = std::env::var("MUSONIC_EXTENSION_TOKEN").unwrap_or_default();
    anyhow::ensure!(!token.is_empty(), "{EXTENSION_CHECK_USAGE}");
    let report = providers::extension::check_http(address, &token, &track).await?;
    print!("{report}");
    let failed = report.checks.iter().filter(|(_, r)| r.is_err()).count();
    anyhow::ensure!(
        failed == 0,
        "{failed} of {} checks failed",
        report.checks.len()
    );
    println!("All {} checks passed.", report.checks.len());
    Ok(())
}

const EXTENSION_PACK_USAGE: &str =
    "usage: extension pack <manifest.json> <extension.wasm> [-o <file.musonic>]";

/// `extension pack`: makes a `.musonic` file from a manifest and a component, both checked.
fn extension_pack(args: &[String]) -> Result<()> {
    let (Some(manifest), Some(component)) = (args.first(), args.get(1)) else {
        anyhow::bail!(EXTENSION_PACK_USAGE);
    };
    let manifest_json = std::fs::read(manifest).with_context(|| format!("reading {manifest}"))?;
    let wasm = std::fs::read(component).with_context(|| format!("reading {component}"))?;
    let bytes = providers::wasm::pack(&manifest_json, &wasm)?;
    let package = providers::wasm::read_package(&bytes)?;
    let out = match args.get(2).map(String::as_str) {
        Some("-o") => args
            .get(3)
            .cloned()
            .ok_or_else(|| anyhow::anyhow!(EXTENSION_PACK_USAGE))?,
        Some(_) => anyhow::bail!(EXTENSION_PACK_USAGE),
        None => format!(
            "{}-{}.musonic",
            package.manifest.id, package.manifest.version
        ),
    };
    // Compiled once here: a component the server could not run is refused now.
    let cache = std::env::temp_dir().join(format!("musonic-pack-{}", std::process::id()));
    let loaded = providers::wasm::WasmRuntime::new(cache.clone()).and_then(|rt| rt.load(&package));
    let _ = std::fs::remove_dir_all(&cache);
    loaded?;
    std::fs::write(&out, &bytes).with_context(|| format!("writing {out}"))?;
    println!(
        "{out}: {} {} ({} KiB), network: {}",
        package.manifest.name,
        package.manifest.version,
        bytes.len().div_ceil(1024),
        package
            .manifest
            .permissions
            .as_ref()
            .filter(|p| !p.network.is_empty())
            .map_or("none".to_owned(), |p| p.network.join(", "))
    );
    Ok(())
}

const EXTENSION_CHECK_FILE_USAGE: &str = "usage: extension check <file.musonic> \
    [--setting <key>=<value>]... [--provider-id <id> | --title <title> [--artist <artist>]...] \
    [--album <album>] [--isrc <isrc>] [--duration <seconds>] [--playlist <url>]; \
    a setting value starting with @ is read from that file (@/path/to/arl)";

/// `extension check <file.musonic>`: runs it as the server would, then prints the report.
async fn extension_check_file(args: &[String]) -> Result<()> {
    use std::time::Instant;
    let file = &args[0];
    let mut track = providers::TrackQuery::default();
    let mut settings = Vec::new();
    let mut playlist = None;
    let mut rest = args[1..].iter();
    while let Some(flag) = rest.next() {
        let value = rest
            .next()
            .ok_or_else(|| anyhow::anyhow!("{flag} needs a value; {EXTENSION_CHECK_FILE_USAGE}"))?
            .clone();
        match flag.as_str() {
            "--setting" => {
                let (k, v) = value
                    .split_once('=')
                    .ok_or_else(|| anyhow::anyhow!("--setting <key>=<value>"))?;
                let v = match v.strip_prefix('@') {
                    Some(path) => std::fs::read_to_string(path)
                        .with_context(|| format!("reading {path}"))?
                        .trim()
                        .to_owned(),
                    None => v.to_owned(),
                };
                settings.push((k.to_owned(), v));
            }
            "--provider-id" => track.provider_id = Some(value),
            "--title" => track.title = value,
            "--artist" => track.artists.push(value),
            "--album" => track.album = Some(value),
            "--isrc" => track.isrc = Some(value),
            "--duration" => track.duration = value.parse().context("--duration: seconds")?,
            "--playlist" => playlist = Some(value),
            _ => anyhow::bail!("unknown option {flag}; {EXTENSION_CHECK_FILE_USAGE}"),
        }
    }
    let mut report = providers::conformance::Report::default();
    let bytes = std::fs::read(file).with_context(|| format!("reading {file}"))?;
    let package = match providers::wasm::read_package(&bytes) {
        Ok(p) => {
            report.push("package and manifest are valid", Ok(()));
            p
        }
        Err(e) => {
            report.push("package and manifest are valid", Err(format!("{e:#}")));
            print!("{report}");
            anyhow::bail!("not a valid .musonic file");
        }
    };
    let m = package.manifest.clone();
    println!(
        "{} {} ({}), network: {}",
        m.name,
        m.version,
        m.id,
        m.permissions
            .as_ref()
            .filter(|p| !p.network.is_empty())
            .map_or("none".to_owned(), |p| p.network.join(", "))
    );
    let cache = std::env::temp_dir().join(format!("musonic-check-{}", std::process::id()));
    let rt = providers::wasm::WasmRuntime::new(cache.clone())?;
    let started = Instant::now();
    let loaded = rt.load(&package);
    let compile = started.elapsed();
    let ext = match loaded {
        Ok(e) => {
            report.push(
                "the component compiles and exports what the manifest declares",
                Ok(()),
            );
            e
        }
        Err(e) => {
            report.push(
                "the component compiles and exports what the manifest declares",
                Err(format!("{e:#}")),
            );
            let _ = std::fs::remove_dir_all(&cache);
            print!("{report}");
            anyhow::bail!("the server cannot run it");
        }
    };
    let mut timings = vec![format!("compiled in {} ms", compile.as_millis())];
    if !m.settings.is_empty() {
        for f in &m.settings {
            let v = settings
                .iter()
                .find(|(k, _)| *k == f.key)
                .map_or("", |(_, v)| v.as_str());
            report.push(
                "every setting given fits its field",
                f.accepts(v).map_err(|e| format!("{}: {e}", f.key)),
            );
        }
        report.push(
            "the extension accepts the settings",
            match ext.configure(settings.clone(), "en").await {
                Ok(Ok(())) => Ok(()),
                Ok(Err(fields)) => Err(fields
                    .iter()
                    .map(|f| format!("{}: {}", f.key, f.message))
                    .collect::<Vec<_>>()
                    .join("; ")),
                Err(e) => Err(format!("{e:#}")),
            },
        );
        report.push(
            "status answers ok",
            match ext.status("en").await {
                providers::extension::Probe::Ok => Ok(()),
                other => Err(format!("{other:?}")),
            },
        );
    }
    if ext.serves_audio() {
        use providers::AudioProvider;
        if track.provider_id.is_none() && track.title.is_empty() {
            report.push(
                "audio: a known track is given",
                Err("--provider-id or --title".into()),
            );
        } else {
            // The first audio, as a listener hears it: resolve, then the first 128 KiB.
            let started = Instant::now();
            if let Ok(Some(a)) = ext.open(&track, providers::Quality::Flac).await {
                let resolved = started.elapsed();
                let _ = a.fetcher.fetch(0, stream::FIRST_READ.min(a.size) - 1).await;
                timings.push(format!(
                    "first audio in {} ms (resolve {} ms)",
                    started.elapsed().as_millis(),
                    resolved.as_millis()
                ));
            }
            let unknown = providers::TrackQuery {
                provider_id: Some("musonic-conformance-unknown-0".into()),
                title: "Musonic conformance: no such song zq9x".into(),
                artists: vec!["Nobody zq9x".into()],
                ..Default::default()
            };
            let audio = providers::conformance::check(&ext, &track, &unknown).await?;
            report.checks.extend(audio.checks);
        }
    }
    if m.has(providers::extension::PLAYLISTS_IMPORT) {
        match &playlist {
            None => report.push(
                "playlists: an address is given",
                Err("--playlist <url>".into()),
            ),
            Some(url) => {
                let started = Instant::now();
                report.push(
                    "playlists: it reads the playlist",
                    match ext.read_playlist(url).await {
                        Ok(p) if !p.tracks.is_empty() => {
                            timings.push(format!(
                                "playlist « {} » ({} songs) read in {} ms",
                                p.name,
                                p.tracks.len(),
                                started.elapsed().as_millis()
                            ));
                            Ok(())
                        }
                        Ok(_) => Err("no songs".into()),
                        Err(e) => Err(format!("{e:#}")),
                    },
                );
            }
        }
    }
    let _ = std::fs::remove_dir_all(&cache);
    print!("{report}");
    for t in timings {
        println!("      {t}");
    }
    let failed = report.checks.iter().filter(|(_, r)| r.is_err()).count();
    anyhow::ensure!(
        failed == 0,
        "{failed} of {} checks failed",
        report.checks.len()
    );
    println!("All {} checks passed.", report.checks.len());
    Ok(())
}

pub fn init_tracing() {
    use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};
    tracing_subscriber::registry()
        .with(
            // lofty warns about every file it estimates the duration of.
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info,lofty=error".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        // The last lines, for the console.
        .with(
            tracing_subscriber::fmt::layer()
                .with_ansi(false)
                .with_writer(logs::Memory),
        )
        .init();
}

pub async fn run(mut config: Config, mut ext: Extensions) -> Result<()> {
    std::fs::create_dir_all(&config.data_dir)
        .with_context(|| format!("creating {}", config.data_dir.display()))?;
    // Stream files of a hard stop (power cut, killed container) would stay for ever.
    let leftovers = stream::remove_leftover_parts(&config.data_dir.join("tmp/streams"));
    if leftovers > 0 {
        tracing::info!(files = leftovers, "removed leftover stream files");
    }
    let db = Db::open(&config.data_dir.join("musonic.db"))?;
    // Settings changed in the console go over the configuration.
    config = db
        .call(move |c| {
            settings::apply(c, &mut config)?;
            Ok(config)
        })
        .await?;
    tracing::info!(
        version = env!("CARGO_PKG_VERSION"),
        schema = db::SCHEMA_VERSION,
        music_dirs = ?config.music_folders(),
        providers = ?ext.providers.iter().map(|p| p.id()).collect::<Vec<_>>(),
        "musonic-server starting"
    );

    let roots = config.music_folders();
    config.music_dir = roots.first().cloned();
    let library = match roots.is_empty() {
        false => {
            let scanners = Scanner::all(&db, &roots).await?;
            let every = (config.scan_interval_minutes > 0)
                .then(|| Duration::from_secs(config.scan_interval_minutes * 60));
            let service = LibraryService::start(scanners, every);
            library::loudness::start(
                db.clone(),
                subsonic::ffmpeg_bin(),
                config.measure_volume,
                service.scanned(),
            );
            Some(service)
        }
        true => None,
    };

    let users = open_users(&config, db.clone())?;
    if users.count().await? == 0 {
        tracing::warn!(
            "no account yet: create the administrator with `musonic-server user add <name> --admin` \
             (Docker: `docker compose exec musonic-server musonic-server user add <name> --admin`)"
        );
    }
    let mut state = server::AppState::new(db, library, users, config.data_dir.clone());
    state.journal = journal::Journal::open(&config.data_dir.join("events.db"))
        .context("opening the journal (events.db)")?;
    state.journal.load_settings(&state.db).await?;
    state.journal.maintain();
    state
        .journal
        .log(journal::Entry::new("server.start").detail(env!("CARGO_PKG_VERSION")));
    state.provider_health = Arc::new(providers::ProviderHealth::with_journal(
        state.journal.clone(),
    ));
    state.settings_now = Arc::new(settings::of(&config));
    state.admin_dir = admin_dir(&config);
    state.music_dir = config.music_dir.clone();
    state.import_dir = config.import_dir.clone();
    webapp::set_update_check(config.update_check);
    state.metrics = Some(metrics::Metrics::start(metrics::Options {
        db: Some(state.db.clone()),
        data_dir: config.data_dir.clone(),
        music_dir: config.music_dir.clone(),
        check_releases: config.update_check,
        host_net_dev: config.host_net_dev.clone(),
    }));
    match &state.admin_dir {
        Some(d) => tracing::info!("administration console: {}", d.display()),
        None => tracing::info!("no administration console installed"),
    }
    if config.online {
        state.online = Some(Arc::new(online::Deezer::new(&config.deezer_api_url)?));
    }
    let mut sources = std::mem::take(&mut ext.playlist_sources);
    if let Some(dz) = &state.online {
        sources.push(Arc::new(playlist_import::DeezerPlaylists::new(dz.clone())));
    }
    let youtube = Arc::new(playlist_import::YouTubePlaylists::new(
        playlist_import::youtube::API_URL,
    )?);
    youtube.load_key(&state.db).await;
    sources.push(youtube.clone());
    state.youtube = Some(youtube);
    state.scrobbling.load_lastfm_app().await;
    state.scrobbling.load_listenbrainz_url().await;
    state.scrobbling.clone().start();
    tracing::info!(
        sources = ?sources.iter().map(|s| s.id()).collect::<Vec<_>>(),
        "playlist import sources"
    );
    state.playlist_sources = Arc::new(sources);
    state.providers = Arc::new(providers(&config, ext, state.online.clone())?);
    // Extensions added from the console, from their last manifest: nothing waits for them.
    if let Err(e) = state
        .extensions
        .reload(&state.db, &state.users, &state.providers)
        .await
    {
        tracing::warn!("audio extensions not loaded: {e:#}");
    }
    // Credentials set in the console (checked online: in the background).
    {
        let state = state.clone();
        tokio::spawn(async move { api::restore_credentials(&state).await });
    }
    state.podcasts.load_index().await;
    tracing::info!(
        providers = ?state.providers.list().iter().map(|p| p.id()).collect::<Vec<_>>(),
        "audio providers"
    );
    // Streams nobody listens to any more free their disk space.
    // Extensions can be added later from the console: the worker runs whenever imports are on.
    if let (true, Some(root)) = (config.import, &config.music_dir) {
        let quality = model::Quality::parse(&config.import_quality)
            .with_context(|| format!("import_quality: {}", config.import_quality))?;
        state.imports = Some(
            library::import::Importer {
                db: state.db.clone(),
                remote: state.remote(),
                root: root.clone(),
                dir: config.import_dir.clone(),
                quality,
                library: state.library.clone(),
                http: reqwest::Client::new(),
                events: Some(state.events.clone()),
                journal: Some(state.journal.clone()),
            }
            .start(),
        );
    }
    if let (Some(dir), Some(root)) = (&config.inbox_dir, &config.music_dir) {
        let inbox = library::inbox::Inbox {
            dir: config.data_dir.join(dir), // An absolute path replaces the data folder.
            root: root.clone(),
            online: state.online.clone(),
            library: state.library.clone(),
            journal: Some(state.journal.clone()),
        };
        state.inbox = Some(inbox.start().map_err(|e| {
            tracing::error!("watched import folder: {e:#}");
            format!("{e:#}")
        }));
    }
    if config.backup_days > 0 {
        let (db, dir, days, journal) = (
            state.db.clone(),
            config.data_dir.join("backups"),
            config.backup_days,
            state.journal.clone(),
        );
        tokio::spawn(async move {
            let mut every = tokio::time::interval(Duration::from_secs(24 * 3600));
            loop {
                every.tick().await;
                // A restart the same day does not copy the database again (the first tick is
                // at once, while the first requests come in).
                if Db::todays_backup(&dir).is_ok_and(|p| p.is_file()) {
                    continue;
                }
                match db.daily_backup(&dir, days).await {
                    Ok(p) => {
                        tracing::info!("database backed up to {}", p.display());
                        let size = std::fs::metadata(&p).map(|m| m.len()).unwrap_or_default();
                        journal.log(journal::Entry::new("backup.done").detail(size));
                    }
                    Err(e) => {
                        tracing::error!("database backup: {e:#}");
                        journal.log(journal::Entry::new("backup.failed"));
                    }
                }
            }
        });
    }
    playlist_import::PlaylistImports::start(state.clone());
    // Genres of online albums, for the listening statistics (ADR-038).
    if let Some(dz) = state.online.clone() {
        online::genres::start(state.db.clone(), dz);
    }
    // Followed podcasts: their feeds read every hour (an unchanged feed answers « 304 »).
    let podcasts = state.podcasts.clone();
    tokio::spawn(async move {
        let mut every = tokio::time::interval(Duration::from_secs(3600));
        loop {
            every.tick().await;
            podcasts.refresh_all().await;
        }
    });
    let sessions = state.sessions.clone();
    tokio::spawn(async move {
        let mut every = tokio::time::interval(Duration::from_secs(300));
        loop {
            every.tick().await;
            sessions.evict_idle().await;
        }
    });
    let app = server::router(state);
    let listener = tokio::net::TcpListener::bind(config.bind)
        .await
        .with_context(|| format!("binding {}", config.bind))?;
    tracing::info!("listening on http://{}", config.bind);
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal())
    .await?;
    Ok(())
}

/// Ctrl+C, or SIGTERM from `docker stop` / `systemctl stop` (AUD-015 F03): the server stops
/// taking new requests and finishes the ones in progress, instead of being killed 10 s later.
async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let term = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut s) => {
                s.recv().await;
            }
            Err(_) => std::future::pending::<()>().await,
        }
    };
    #[cfg(not(unix))]
    let term = std::future::pending::<()>();
    tokio::select! {
        () = ctrl_c => {}
        () = term => {}
    }
    tracing::info!("stopping");
}

/// Where the built administration console is: the setting, else next to the binary, else the
/// usual system place.
fn admin_dir(config: &Config) -> Option<std::path::PathBuf> {
    let next_to_binary = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.join("admin")));
    config
        .admin_dir
        .clone()
        .into_iter()
        .chain(next_to_binary)
        .chain([std::path::PathBuf::from("/usr/share/musonic/admin")])
        .find(|d| d.join("index.html").is_file())
}

/// `<data>/tmp/whole`: songs of a relay that ignores ranges, written whole (nameless files,
/// freed once read). In the data folder because the container's own `/tmp` may be read-only.
fn whole_dir(config: &Config) -> Result<std::path::PathBuf> {
    let dir = config.data_dir.join("tmp").join("whole");
    std::fs::create_dir_all(&dir).with_context(|| format!("creating {}", dir.display()))?;
    Ok(dir)
}

/// Providers in the order they are tried: the binary's own, the extensions added from the
/// console ([`extension_registry`]), the configured Subsonic server, then online previews.
fn providers(
    config: &Config,
    ext: Extensions,
    online: Option<Arc<online::Deezer>>,
) -> Result<providers::ProviderChain> {
    let mut last: Vec<Arc<dyn AudioProvider>> = Vec::new();
    if let Some(url) = &config.subsonic_provider_url {
        let user = config
            .subsonic_provider_user
            .as_deref()
            .context("subsonic_provider_url needs subsonic_provider_user")?;
        let password = std::env::var("MUSONIC_SUBSONIC_PROVIDER_PASSWORD")
            .context("subsonic_provider_url needs MUSONIC_SUBSONIC_PROVIDER_PASSWORD")?;
        last.push(Arc::new(
            providers::SubsonicProvider::new(url, user, &password)?
                .with_whole_dir(whole_dir(config)?),
        ));
    }
    if let Some(dz) = online.filter(|_| config.online_previews) {
        last.push(Arc::new(
            providers::DeezerPreview::new(dz).with_whole_dir(whole_dir(config)?),
        ));
    }
    Ok(providers::ProviderChain::new(ext.providers, last))
}

/// Imports from a copy of a Navidrome database (scan the library first: tracks are matched by
/// their files).
pub async fn import_navidrome(
    config: Config,
    path: std::path::PathBuf,
    opts: library::navidrome::NavidromeOptions,
) -> Result<library::navidrome::NavidromeReport> {
    std::fs::create_dir_all(&config.data_dir)?;
    let db = Db::open(&config.data_dir.join("musonic.db"))?;
    db.call(move |c| library::navidrome::import(c, &path, opts))
        .await
}

/// One scan of the library, then exit (`musonic-server scan [--full]`).
pub async fn scan_once(config: Config, full: bool) -> Result<ScanStats> {
    let roots = config.music_folders();
    if roots.is_empty() {
        anyhow::bail!("no music folder configured (MUSONIC_MUSIC_DIR)");
    }
    std::fs::create_dir_all(&config.data_dir)?;
    let db = Db::open(&config.data_dir.join("musonic.db"))?;
    let mut stats = ScanStats::default();
    for scanner in Scanner::all(&db, &roots).await? {
        stats.add(scanner.scan(full).await?);
    }
    Ok(stats)
}

fn open_users(config: &Config, db: Db) -> Result<Users> {
    let key = std::env::var("MUSONIC_SECRET_KEY").ok();
    let secrets = SecretBox::load(
        key.as_deref().filter(|k| !k.trim().is_empty()),
        &config.data_dir,
    )?;
    // The relay's account, when the relay is on (ADR-031).
    let relay = config
        .subsonic_provider_url
        .as_ref()
        .and(config.subsonic_provider_user.as_deref());
    if let Some(name) = relay {
        tracing::info!(
            "Subsonic relay: the account {name:?}, if it exists here, sees the library only"
        );
    }
    Ok(Users::new(db, secrets, config.legacy_auth).with_relay_account(relay))
}

/// `musonic-server user add <name> [--admin]`, password from `MUSONIC_PASSWORD` or stdin.
pub async fn add_user(config: Config, username: &str, admin: bool) -> Result<()> {
    std::fs::create_dir_all(&config.data_dir)?;
    let db = Db::open(&config.data_dir.join("musonic.db"))?;
    let password = match std::env::var("MUSONIC_PASSWORD") {
        Ok(p) if !p.is_empty() => p,
        // Typed in: not shown (AUD-015 F14). Piped in: read as it comes.
        _ if std::io::IsTerminal::is_terminal(&std::io::stdin()) => {
            rpassword::prompt_password(format!("Password for {username}: "))?
        }
        _ => {
            let mut line = String::new();
            std::io::stdin().read_line(&mut line)?;
            line.trim_end_matches(['\r', '\n']).to_owned()
        }
    };
    let user = open_users(&config, db)?
        .create(username, &password, admin)
        .await?;
    println!(
        "created {} ({})",
        user.username,
        if user.is_admin {
            "administrator"
        } else {
            "user"
        }
    );
    Ok(())
}

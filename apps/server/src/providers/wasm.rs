//! Audio extensions shipped as files (`.musonic`, ADR-032): WebAssembly components (WASI 0.2)
//! run inside the server, in a sandbox.
//!
//! - One file for every processor: compiled to machine code once, then kept in the data folder
//!   (`extensions/`) and loaded from there at the next starts.
//! - Sandbox: no file system, no environment; network only to the domains of the manifest's
//!   `permissions.network`, through connections the server keeps open and shares; memory and
//!   time limited per call.
//! - The interface (`wit/extension.wit`, `musonic:extension@1.0.0`) mirrors the HTTP protocol
//!   v1: `resolve`, then `read` of byte ranges with the handle it returned. A handle is enough
//!   on its own, so any instance of a small pool serves any read, in parallel.
//!
//! Measured on the 2-core ARM server (December 2026): +0.19 ms before the first audio and
//! +1.3 ms per 1 MiB piece against the same code built in, the network being the same.

use std::{
    io::Read,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use anyhow::{Context, Result, anyhow, bail, ensure};
use async_trait::async_trait;
use bytes::Bytes;
use wasmtime::{
    Config, Engine, Store, StoreLimits, StoreLimitsBuilder, UpdateDeadline,
    component::{Component, Linker, ResourceTable},
};
use wasmtime_wasi::{WasiCtx, WasiCtxView, WasiView};
use wasmtime_wasi_http::{
    RequestOptions, WasiBody, WasiHttpCtx, WasiHttpCtxView, WasiHttpHooks, WasiHttpView,
};

use super::{
    AudioFormat, AudioProvider, CredentialsExpired, Quality, RangeFetcher, RemoteAudio, TrackQuery,
    extension::{AUDIO_RESOLVE, Manifest, PLAYLISTS_IMPORT, Permissions, intern, provider_id},
};

mod bindings {
    wasmtime::component::bindgen!({
        path: "wit",
        world: "full",
        exports: { default: async },
    });
}

use bindings::exports::musonic::extension::{audio as wit, playlists as wpl, settings as wset};
use bindings::musonic::extension::types::Error as WitError;

/// The largest `.musonic` file accepted, and the largest component inside.
pub const MAX_PACKAGE: usize = 32 * 1024 * 1024;
const MAX_COMPONENT: u64 = 24 * 1024 * 1024;
/// Linear memory an instance may use.
const MAX_MEMORY: usize = 64 * 1024 * 1024;
/// The longest a call may take, network included (the HTTP protocol allows 15 s for a range).
const CALL_TIMEOUT: Duration = Duration::from_secs(20);
/// Instances kept ready per extension (more are made while that many calls run at once).
/// Starting a song runs several reads at once: fewer would sign in again on new instances
/// (measured: +30 ms to the first audio with 4).
const POOL: usize = 8;
/// An instance whose memory grew past this is not kept (WebAssembly memory never shrinks).
const KEEP_BELOW: usize = 32 * 1024 * 1024;
/// Instances beyond the first are let go after this long unused.
const IDLE: Duration = Duration::from_secs(300);
const TICK: Duration = Duration::from_millis(10);
/// Files a package may hold; anything else is refused.
const ENTRIES: &[&str] = &[
    "manifest.json",
    "extension.wasm",
    "icon.svg",
    "icon.png",
    "LICENSE",
    "README.md",
];

/// The extension's file, read and checked.
pub struct Package {
    pub manifest: Manifest,
    pub component: Vec<u8>,
}

/// Reads a `.musonic` file: a zip with `manifest.json` and `extension.wasm`.
pub fn read_package(bytes: &[u8]) -> Result<Package> {
    ensure!(
        bytes.len() <= MAX_PACKAGE,
        "package larger than {} MiB",
        MAX_PACKAGE >> 20
    );
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes))
        .context("not a .musonic file (zip expected)")?;
    ensure!(zip.len() <= ENTRIES.len(), "too many files in the package");
    let mut manifest = None;
    let mut component = None;
    for i in 0..zip.len() {
        let entry = zip.by_index(i)?;
        let name = entry
            .name()
            .context("file name in the package")?
            .into_owned();
        ensure!(
            ENTRIES.contains(&name.as_str()),
            "unexpected file in the package: {name:?}"
        );
        let limit = if name == "extension.wasm" {
            MAX_COMPONENT
        } else {
            1024 * 1024
        };
        // Read at most one byte more than allowed: a declared size can lie.
        let mut data = Vec::new();
        entry.take(limit + 1).read_to_end(&mut data)?;
        ensure!(data.len() as u64 <= limit, "{name}: too large");
        match name.as_str() {
            "manifest.json" => manifest = Some(data),
            "extension.wasm" => component = Some(data),
            _ => {}
        }
    }
    let manifest: Manifest =
        serde_json::from_slice(&manifest.context("no manifest.json in the package")?)
            .context("manifest.json")?;
    manifest.validate().context("manifest")?;
    let component = component.context("no extension.wasm in the package")?;
    ensure!(
        component.starts_with(b"\0asm"),
        "extension.wasm is not WebAssembly"
    );
    Ok(Package {
        manifest,
        component,
    })
}

/// Builds a `.musonic` file (the `extension pack` command, and the tests).
pub fn pack(manifest_json: &[u8], component: &[u8]) -> Result<Vec<u8>> {
    use std::io::Write;
    let mut out = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let opts = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    out.start_file("manifest.json", opts)?;
    out.write_all(manifest_json)?;
    out.start_file("extension.wasm", opts)?;
    out.write_all(component)?;
    let bytes = out.finish()?.into_inner();
    read_package(&bytes)?;
    Ok(bytes)
}

/// The connections shared by every extension shipped as a file, kept open and reused: a new
/// TLS handshake per request cost about 50 ms more before the first audio (ADR-032, step 1b).
type Pooled = hyper_util::client::legacy::Client<
    hyper_rustls::HttpsConnector<hyper_util::client::legacy::connect::HttpConnector>,
    WasiBody,
>;

/// What the extensions shipped as files share: the engine, the linker, the connections.
pub struct WasmRuntime {
    engine: Engine,
    linker: Linker<State>,
    http: Pooled,
    cache: PathBuf,
}

impl WasmRuntime {
    /// `cache`: where compiled code is kept (`<data>/extensions`).
    pub fn new(cache: PathBuf) -> Result<Arc<Self>> {
        let mut config = Config::new();
        config.epoch_interruption(true);
        config.cranelift_opt_level(wasmtime::OptLevel::Speed);
        let engine = Engine::new(&config).map_err(|e| anyhow!("{e:?}"))?;
        // The clock of the time limits: a tick every 10 ms.
        let weak = engine.weak();
        std::thread::Builder::new()
            .name("wasm-epoch".into())
            .spawn(move || {
                while let Some(engine) = weak.upgrade() {
                    engine.increment_epoch();
                    drop(engine);
                    std::thread::sleep(TICK);
                }
            })?;
        let mut linker = Linker::new(&engine);
        wasmtime_wasi::p2::add_to_linker_async(&mut linker).map_err(|e| anyhow!("{e:?}"))?;
        wasmtime_wasi_http::p2::add_only_http_to_linker_async(&mut linker)
            .map_err(|e| anyhow!("{e:?}"))?;
        let https = hyper_rustls::HttpsConnectorBuilder::new()
            .with_webpki_roots()
            .https_only()
            .enable_http1()
            .build();
        let http =
            hyper_util::client::legacy::Client::builder(hyper_util::rt::TokioExecutor::new())
                .pool_idle_timeout(Duration::from_secs(30))
                .pool_max_idle_per_host(32)
                .build(https);
        std::fs::create_dir_all(&cache).with_context(|| format!("creating {}", cache.display()))?;
        Ok(Arc::new(Self {
            engine,
            linker,
            http,
            cache,
        }))
    }

    /// The file name of the machine code of `package`: it depends on the component and on
    /// this engine (its version and settings).
    fn key(&self, package: &Package) -> String {
        use std::hash::{Hash, Hasher};
        let mut h = std::collections::hash_map::DefaultHasher::new();
        self.engine.precompile_compatibility_hash().hash(&mut h);
        format!(
            "{}-{}-{:016x}.cwasm",
            package.manifest.id,
            &blake3::hash(&package.component).to_hex()[..16],
            h.finish()
        )
    }

    /// The machine code of `package`, from the cache or compiled now (then kept).
    fn compile(&self, package: &Package) -> Result<Component> {
        let path = self.cache.join(self.key(package));
        if path.exists() {
            // SAFETY: the file was written by `precompile_component` of an engine with the same
            // compatibility hash (in its name), in the server's own data folder.
            match unsafe { Component::deserialize_file(&self.engine, &path) } {
                Ok(c) => return Ok(c),
                Err(e) => {
                    tracing::warn!(file = %path.display(), "compiled extension unreadable, compiling again: {e:?}")
                }
            }
        }
        let started = Instant::now();
        let code = self
            .engine
            .precompile_component(&package.component)
            .map_err(|e| anyhow!("{e:?}"))
            .context("extension.wasm is not a valid component")?;
        let tmp = path.with_extension("tmp");
        std::fs::write(&tmp, &code)?;
        std::fs::rename(&tmp, &path)?;
        tracing::info!(extension = %package.manifest.id, ms = started.elapsed().as_millis() as u64, "extension compiled");
        // SAFETY: just written by this engine.
        unsafe { Component::deserialize_file(&self.engine, &path) }.map_err(|e| anyhow!("{e:?}"))
    }

    /// An extension ready to answer: compiled, linked, checked against the interface.
    pub fn load(self: &Arc<Self>, package: &Package) -> Result<WasmExtension> {
        let component = self.compile(package)?;
        let pre = self
            .linker
            .instantiate_pre(&component)
            .map_err(|e| anyhow!("{e:?}"))
            .context("the extension asks for something this server does not provide")?;
        let m = &package.manifest;
        let audio = wit::GuestIndices::new(&pre).ok();
        let settings = wset::GuestIndices::new(&pre).ok();
        let playlists = wpl::GuestIndices::new(&pre).ok();
        ensure!(
            !m.has(AUDIO_RESOLVE) || audio.is_some(),
            "the manifest declares {AUDIO_RESOLVE:?} but extension.wasm does not export musonic:extension/audio@1.0.0"
        );
        ensure!(
            m.settings.is_empty() || settings.is_some(),
            "the manifest declares settings but extension.wasm does not export musonic:extension/settings@1.0.0"
        );
        ensure!(
            !m.has(PLAYLISTS_IMPORT) || playlists.is_some(),
            "the manifest declares {PLAYLISTS_IMPORT:?} but extension.wasm does not export musonic:extension/playlists@1.0.0"
        );
        let manifest = package.manifest.clone();
        let ext = WasmExtension {
            inner: Arc::new_cyclic(|me| Inner {
                me: me.clone(),
                runtime: self.clone(),
                pre,
                audio: audio.filter(|_| manifest.has(AUDIO_RESOLVE)),
                settings: settings.filter(|_| !manifest.settings.is_empty()),
                playlists: playlists.filter(|_| manifest.has(PLAYLISTS_IMPORT)),
                id: intern(provider_id(&manifest.id)),
                name: intern(manifest.name.clone()),
                namespace: manifest
                    .audio
                    .as_ref()
                    .and_then(|a| a.namespace.clone())
                    .map(intern),
                permissions: manifest.permissions.clone().unwrap_or_default(),
                values: Mutex::new(Arc::new(Values::of(&manifest, Vec::new(), 0))),
                manifest,
                free: Mutex::default(),
                latencies: Mutex::default(),
            }),
        };
        // Instances unused for a while are let go, every minute, as long as the extension lives.
        if let Ok(rt) = tokio::runtime::Handle::try_current() {
            let weak = Arc::downgrade(&ext.inner);
            rt.spawn(async move {
                let mut tick = tokio::time::interval(Duration::from_secs(60));
                tick.tick().await;
                loop {
                    tick.tick().await;
                    let Some(inner) = weak.upgrade() else { break };
                    inner.trim();
                }
            });
        }
        Ok(ext)
    }

    /// Removes the compiled code of the extension `id` (when it is removed).
    pub fn forget(&self, id: &str) {
        self.prune(id, &[]);
    }

    /// Removes the compiled code of the extension `id` but that of `keep` (its version and the
    /// one before): older versions, or code of an older server, would pile up.
    pub fn prune(&self, id: &str, keep: &[&Package]) {
        let Ok(dir) = std::fs::read_dir(&self.cache) else {
            return;
        };
        let kept: Vec<String> = keep.iter().map(|p| self.key(p)).collect();
        for entry in dir.flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if cache_owner(&name) == Some(id) && !kept.iter().any(|k| *k == *name) {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
}

/// The extension a compiled file belongs to: `<id>-<component>-<engine>.cwasm` (an id may
/// hold `-`, the two hashes do not).
fn cache_owner(name: &str) -> Option<&str> {
    let stem = name.strip_suffix(".cwasm")?;
    let mut parts = stem.rsplitn(3, '-');
    let (_engine, _component, id) = (parts.next()?, parts.next()?, parts.next()?);
    Some(id)
}

/// The state of one instance.
struct State {
    wasi: WasiCtx,
    http: WasiHttpCtx,
    table: ResourceTable,
    hooks: Hooks,
    limits: Limits,
}

/// The limits of an instance, and how much memory it holds now.
struct Limits {
    inner: StoreLimits,
    memory: usize,
}

impl wasmtime::ResourceLimiter for Limits {
    fn memory_growing(
        &mut self,
        current: usize,
        desired: usize,
        maximum: Option<usize>,
    ) -> wasmtime::Result<bool> {
        let ok = self.inner.memory_growing(current, desired, maximum)?;
        if ok {
            self.memory = self.memory - current.min(self.memory) + desired;
        }
        Ok(ok)
    }

    fn table_growing(
        &mut self,
        current: usize,
        desired: usize,
        maximum: Option<usize>,
    ) -> wasmtime::Result<bool> {
        self.inner.table_growing(current, desired, maximum)
    }

    fn instances(&self) -> usize {
        self.inner.instances()
    }

    fn tables(&self) -> usize {
        self.inner.tables()
    }

    fn memories(&self) -> usize {
        self.inner.memories()
    }
}

impl WasiView for State {
    fn ctx(&mut self) -> WasiCtxView<'_> {
        WasiCtxView {
            ctx: &mut self.wasi,
            table: &mut self.table,
        }
    }
}

impl WasiHttpView for State {
    fn http(&mut self) -> WasiHttpCtxView<'_> {
        WasiHttpCtxView {
            ctx: &mut self.http,
            table: &mut self.table,
            hooks: &mut self.hooks,
        }
    }
}

/// The network of an extension: its declared domains only, over the shared connections.
struct Hooks {
    extension: &'static str,
    permissions: Permissions,
    http: Pooled,
}

/// Requests refused since the server started (undeclared domain, or not HTTPS).
static DENIED: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

type HttpError = wasmtime_wasi_http::Error;
type IoFuture = Box<dyn Future<Output = Result<(), HttpError>> + Send>;

impl WasiHttpHooks for Hooks {
    fn send_request(
        &mut self,
        request: http::Request<WasiBody>,
        options: Option<RequestOptions>,
        fut: IoFuture,
    ) -> Box<dyn Future<Output = Result<(http::Response<WasiBody>, IoFuture), HttpError>> + Send>
    {
        use http_body_util::BodyExt;
        _ = fut;
        let allowed = request.uri().scheme_str() == Some("https")
            && request
                .uri()
                .host()
                .is_some_and(|h| self.permissions.allows(h));
        if !allowed {
            DENIED.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            tracing::warn!(
                extension = self.extension,
                host = request.uri().host().unwrap_or(""),
                "extension request refused: not HTTPS to a domain its manifest declares"
            );
        }
        let http = self.http.clone();
        Box::new(async move {
            if !allowed {
                return Err(HttpError::HttpRequestDenied);
            }
            let wait = options
                .and_then(|o| o.first_byte_timeout)
                .unwrap_or(Duration::from_secs(15));
            // A GET or HEAD has no body: sent again once if a kept connection was closed by
            // the other side meanwhile.
            let again =
                matches!(*request.method(), http::Method::GET | http::Method::HEAD).then(|| {
                    let mut b = http::Request::builder()
                        .method(request.method().clone())
                        .uri(request.uri().clone())
                        .version(request.version());
                    for (k, v) in request.headers() {
                        b = b.header(k, v);
                    }
                    b
                });
            let first = tokio::time::timeout(wait, http.request(request))
                .await
                .map_err(|_| HttpError::ConnectionReadTimeout)?;
            let res = match (first, again) {
                (Ok(r), _) => r,
                (Err(_), Some(b)) => {
                    let empty = http_body_util::Empty::new()
                        .map_err(|never| match never {})
                        .boxed_unsync();
                    let req = b
                        .body(empty)
                        .map_err(|_| HttpError::HttpRequestUriInvalid)?;
                    tokio::time::timeout(wait, http.request(req))
                        .await
                        .map_err(|_| HttpError::ConnectionReadTimeout)?
                        .map_err(|_| HttpError::HttpProtocolError)?
                }
                (Err(_), None) => return Err(HttpError::HttpProtocolError),
            };
            let res = res.map(|b| b.map_err(HttpError::from).boxed_unsync());
            Ok((res, Box::new(async { Ok(()) }) as IoFuture))
        })
    }
}

struct Instance {
    store: Store<State>,
    audio: Option<wit::Guest>,
    settings: Option<wset::Guest>,
    playlists: Option<wpl::Guest>,
    /// The generation of the settings it was given.
    generation: u64,
    /// When it last ended a call.
    used: Instant,
    /// Whether it was asked its status once (an extension signs in to its service then).
    warm: bool,
}

/// The settings values an extension is given: every field of its manifest, in order.
struct Values {
    generation: u64,
    list: Vec<(String, String)>,
}

impl Values {
    /// `set`: the values saved (others: their default, or empty).
    fn of(manifest: &Manifest, set: Vec<(String, String)>, generation: u64) -> Self {
        let list = manifest
            .settings
            .iter()
            .map(|f| {
                let v = set
                    .iter()
                    .find(|(k, _)| *k == f.key)
                    .map(|(_, v)| v.clone())
                    .filter(|v| !v.is_empty())
                    .or_else(|| f.default.clone())
                    .unwrap_or_default();
                (f.key.clone(), v)
            })
            .collect();
        Self { generation, list }
    }
}

/// A value the extension refused, for the console.
#[derive(Debug, Clone, serde::Serialize)]
pub struct FieldError {
    pub key: String,
    pub message: String,
}

struct Inner {
    /// Itself, to warm an instance up in the background.
    me: std::sync::Weak<Inner>,
    runtime: Arc<WasmRuntime>,
    pre: wasmtime::component::InstancePre<State>,
    audio: Option<wit::GuestIndices>,
    settings: Option<wset::GuestIndices>,
    playlists: Option<wpl::GuestIndices>,
    manifest: Manifest,
    id: &'static str,
    name: &'static str,
    namespace: Option<&'static str>,
    permissions: Permissions,
    values: Mutex<Arc<Values>>,
    free: Mutex<Vec<Instance>>,
    latencies: Mutex<std::collections::VecDeque<Duration>>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn wasm_error(name: &str, e: WitError) -> anyhow::Error {
    match e {
        WitError::CredentialsExpired(m) => CredentialsExpired(m).into(),
        WitError::RateLimited(m) => anyhow!("{name}: rate limited: {m}"),
        WitError::Unavailable(m) => anyhow!("{name}: {m}"),
    }
}

impl Inner {
    async fn new_instance(&self) -> Result<Instance> {
        let state = State {
            wasi: WasiCtx::builder().build(),
            http: WasiHttpCtx::new(),
            table: ResourceTable::new(),
            hooks: Hooks {
                extension: self.id,
                permissions: self.permissions.clone(),
                http: self.runtime.http.clone(),
            },
            limits: Limits {
                inner: StoreLimitsBuilder::new()
                    .memory_size(MAX_MEMORY)
                    .instances(16)
                    .build(),
                memory: 0,
            },
        };
        let mut store = Store::new(&self.runtime.engine, state);
        store.limiter(|s| &mut s.limits);
        // Give the thread back every tick: a long call never holds a worker of the server.
        store.set_epoch_deadline(1);
        store.epoch_deadline_callback(|_| Ok(UpdateDeadline::Yield(1)));
        let instance = self
            .pre
            .instantiate_async(&mut store)
            .await
            .map_err(|e| anyhow!("{e:?}"))?;
        let load = |e: wasmtime::Error| anyhow!("{e:?}");
        Ok(Instance {
            audio: self
                .audio
                .as_ref()
                .map(|g| g.load(&mut store, &instance))
                .transpose()
                .map_err(load)?,
            settings: self
                .settings
                .as_ref()
                .map(|g| g.load(&mut store, &instance))
                .transpose()
                .map_err(load)?,
            playlists: self
                .playlists
                .as_ref()
                .map(|g| g.load(&mut store, &instance))
                .transpose()
                .map_err(load)?,
            store,
            generation: u64::MAX,
            used: Instant::now(),
            warm: false,
        })
    }

    /// An instance given the current settings.
    async fn take(&self) -> Result<Instance> {
        let pooled = lock(&self.free).pop();
        let mut i = match pooled {
            Some(i) => i,
            None => self.new_instance().await?,
        };
        let values = lock(&self.values).clone();
        if i.generation != values.generation {
            if let Some(g) = &i.settings {
                let out = tokio::time::timeout(
                    CALL_TIMEOUT,
                    g.call_configure(&mut i.store, &values.list, false, ""),
                )
                .await
                .map_err(|_| {
                    anyhow!(
                        "{}: configure took more than {} s",
                        self.manifest.name,
                        CALL_TIMEOUT.as_secs()
                    )
                })?
                .map_err(|trap| {
                    anyhow!("{}: stopped in configure ({trap:?})", self.manifest.name)
                })?;
                if let Err(errors) = out {
                    // Kept anyway: the console shows the state; the extension answers what it can.
                    tracing::warn!(extension = self.id, ?errors, "settings refused");
                }
            }
            i.generation = values.generation;
        }
        Ok(i)
    }

    /// Puts an instance back after a call that went to its end (a trap or a timeout loses it).
    fn give(&self, mut i: Instance) {
        if i.store.data().limits.memory > KEEP_BELOW {
            return;
        }
        i.used = Instant::now();
        let mut free = lock(&self.free);
        // The most recently used is taken first: it keeps its sign-in warm; the others go
        // after a while unused.
        free.retain(|f| f.used.elapsed() < IDLE);
        if free.len() < POOL {
            free.push(i);
        }
    }

    /// Lets go of the instances unused for a while, but the last one (its sign-in stays warm).
    fn trim(&self) {
        let mut free = lock(&self.free);
        let keep = free.len().saturating_sub(1);
        let mut kept = 0;
        free.retain(|f| {
            let last = kept >= keep;
            kept += 1;
            last || f.used.elapsed() < IDLE
        });
    }

    /// Memory held by the instances kept ready, in bytes.
    fn pooled_memory(&self) -> usize {
        lock(&self.free)
            .iter()
            .map(|i| i.store.data().limits.memory)
            .sum()
    }

    /// Runs `f` on an instance within `limit`; the instance is kept only if the call ended.
    async fn run<T>(
        &self,
        limit: Duration,
        f: impl AsyncFnOnce(&mut Instance) -> wasmtime::Result<T>,
    ) -> Result<T> {
        let mut i = self.take().await?;
        match tokio::time::timeout(limit, f(&mut i)).await {
            Err(_) => bail!(
                "{}: no answer within {} s",
                self.manifest.name,
                limit.as_secs()
            ),
            Ok(Err(trap)) => Err(anyhow!("{}: stopped ({trap:?})", self.manifest.name)),
            Ok(Ok(r)) => {
                self.give_warm(i);
                Ok(r)
            }
        }
    }

    /// Puts an instance back, after asking a new one its status in the background: an
    /// extension keeps its sign-in per instance, and an instance made for a read would
    /// otherwise sign in during the next song's resolve (measured: tens of ms on the first
    /// audio).
    fn give_warm(&self, mut i: Instance) {
        if i.warm || self.settings.is_none() {
            return self.give(i);
        }
        i.warm = true;
        let (Some(me), Ok(rt)) = (self.me.upgrade(), tokio::runtime::Handle::try_current()) else {
            return self.give(i);
        };
        rt.spawn(async move {
            let guest = i.settings.take();
            let ended = match &guest {
                Some(g) => {
                    tokio::time::timeout(Duration::from_secs(5), g.call_status(&mut i.store, ""))
                        .await
                        .is_ok_and(|r| r.is_ok())
                }
                None => true,
            };
            i.settings = guest;
            // A trap or a timeout loses it, as for any call.
            if ended {
                me.give(i);
            }
        });
    }

    async fn call<T>(
        &self,
        f: impl AsyncFnOnce(&mut Instance) -> wasmtime::Result<std::result::Result<T, WitError>>,
    ) -> Result<T> {
        self.run(CALL_TIMEOUT, f)
            .await?
            .map_err(|e| wasm_error(&self.manifest.name, e))
    }

    fn record(&self, d: Duration) {
        let mut l = lock(&self.latencies);
        if l.len() == 200 {
            l.pop_front();
        }
        l.push_back(d);
    }
}

/// An extension shipped as a file: an [`AudioProvider`] like any other.
#[derive(Clone)]
pub struct WasmExtension {
    inner: Arc<Inner>,
}

/// A playlist read by an extension.
#[derive(Debug, Clone)]
pub struct ReadPlaylist {
    pub name: String,
    pub tracks: Vec<TrackQuery>,
    pub truncated: bool,
}

impl WasmExtension {
    pub fn manifest(&self) -> &Manifest {
        &self.inner.manifest
    }

    /// Memory held by its instances kept ready, in bytes.
    pub fn memory(&self) -> usize {
        self.inner.pooled_memory()
    }

    /// Whether it serves audio (it is then placed in the provider chain).
    pub fn serves_audio(&self) -> bool {
        self.inner.audio.is_some()
    }

    /// Gives the saved settings, without checking them (when the server starts).
    pub fn set_settings(&self, values: Vec<(String, String)>) {
        let mut v = lock(&self.inner.values);
        *v = Arc::new(Values::of(&self.inner.manifest, values, v.generation + 1));
    }

    /// New settings, checked by the extension: kept only if it accepts them.
    /// `language`: of the person saving (see [`super::extension::language_code`]).
    pub async fn configure(
        &self,
        values: Vec<(String, String)>,
        language: &str,
    ) -> Result<std::result::Result<(), Vec<FieldError>>> {
        let language = super::extension::language_code(language);
        let Some(_) = &self.inner.settings else {
            bail!("this extension has no settings")
        };
        let next = Values::of(&self.inner.manifest, values.clone(), 0);
        let list = next.list.clone();
        let out = self
            .inner
            .run(CALL_TIMEOUT, async |i: &mut Instance| {
                let g = i.settings.as_ref().expect("checked above");
                let r = g
                    .call_configure(&mut i.store, &list, true, &language)
                    .await?;
                // This instance now holds the new values; the others get them when taken.
                Ok(r)
            })
            .await?;
        match out {
            Ok(()) => {
                self.set_settings(values);
                Ok(Ok(()))
            }
            Err(errors) => Ok(Err(errors
                .into_iter()
                .map(|e| FieldError {
                    key: e.key,
                    message: e.message,
                })
                .collect())),
        }
    }

    /// How it is, for the console, its messages in `language` when it can.
    pub async fn status(&self, language: &str) -> super::extension::Probe {
        use super::extension::Probe;
        let language = super::extension::language_code(language);
        if self.inner.settings.is_none() {
            return Probe::Ok;
        }
        let out = self
            .inner
            .run(Duration::from_secs(5), async |i: &mut Instance| {
                i.settings
                    .as_ref()
                    .expect("checked above")
                    .call_status(&mut i.store, &language)
                    .await
            })
            .await;
        match out {
            Err(e) => Probe::Unreachable(format!("{e:#}")),
            Ok(Ok(None)) => Probe::Ok,
            Ok(Ok(Some(note))) => Probe::Degraded(note),
            Ok(Err(WitError::CredentialsExpired(m))) => Probe::CredentialsExpired(m),
            Ok(Err(WitError::RateLimited(m))) => Probe::Degraded(format!("rate limited: {m}")),
            Ok(Err(WitError::Unavailable(m))) => Probe::Degraded(m),
        }
    }

    /// Whether it reads the playlist at `url`.
    pub fn reads_playlist(&self, url: &str) -> bool {
        self.inner.playlists.is_some()
            && self
                .inner
                .manifest
                .playlists
                .as_ref()
                .is_some_and(|p| p.reads(url))
    }

    /// Reads the playlist at `url`.
    pub async fn read_playlist(&self, url: &str) -> Result<ReadPlaylist> {
        ensure!(
            self.reads_playlist(url),
            "{}: does not read {url}",
            self.inner.manifest.name
        );
        let url = url.to_owned();
        let p = self
            .inner
            .call(async |i: &mut Instance| {
                i.playlists
                    .as_ref()
                    .expect("checked above")
                    .call_read_playlist(&mut i.store, &url)
                    .await
            })
            .await?;
        ensure!(
            p.tracks.len() <= 20_000,
            "{}: playlist of more than 20 000 songs",
            self.inner.manifest.name
        );
        Ok(ReadPlaylist {
            name: p.name.chars().take(200).collect(),
            truncated: p.truncated,
            tracks: p
                .tracks
                .into_iter()
                .map(|t| TrackQuery {
                    provider_id: None,
                    title: t.title,
                    artists: t.artists,
                    album: t.album,
                    isrc: t.isrc,
                    duration: t.duration_seconds.map_or(0, i64::from),
                })
                .collect(),
        })
    }

    /// Median and 95th percentile of the last resolve times, and how many there are.
    pub fn latency(&self) -> (Option<Duration>, Option<Duration>, usize) {
        let mut v: Vec<Duration> = lock(&self.inner.latencies).iter().copied().collect();
        if v.is_empty() {
            return (None, None, 0);
        }
        v.sort();
        let at = |p: f64| v[((v.len() - 1) as f64 * p).round() as usize];
        (Some(at(0.5)), Some(at(0.95)), v.len())
    }
}

fn quality_to(q: Quality) -> wit::Quality {
    match q {
        Quality::Mp3_128 => wit::Quality::Mp3128,
        Quality::Mp3_320 => wit::Quality::Mp3320,
        Quality::Flac => wit::Quality::Flac,
    }
}

#[async_trait]
impl AudioProvider for WasmExtension {
    fn id(&self) -> &'static str {
        self.inner.id
    }

    fn name(&self) -> &'static str {
        self.inner.name
    }

    fn namespace(&self) -> Option<&'static str> {
        self.inner.namespace
    }

    fn imports(&self) -> bool {
        self.inner.manifest.audio.as_ref().is_none_or(|a| a.imports)
    }

    async fn open(&self, track: &TrackQuery, wanted: Quality) -> Result<Option<RemoteAudio>> {
        let started = Instant::now();
        let query = wit::TrackQuery {
            provider_track_id: track.provider_id.clone(),
            title: track.title.clone(),
            artists: track.artists.clone(),
            album: track.album.clone(),
            isrc: track.isrc.clone(),
            duration_seconds: u32::try_from(track.duration).ok().filter(|d| *d > 0),
        };
        let formats = [wit::Format::Mp3, wit::Format::Flac];
        let session = self
            .inner
            .call(async |i: &mut Instance| {
                i.audio
                    .as_ref()
                    .expect("serves audio")
                    .call_resolve(&mut i.store, &query, quality_to(wanted), &formats)
                    .await
            })
            .await?;
        self.inner.record(started.elapsed());
        let Some(s) = session else { return Ok(None) };
        let quality = match s.quality {
            wit::Quality::Mp3128 => Quality::Mp3_128,
            wit::Quality::Mp3320 => Quality::Mp3_320,
            wit::Quality::Flac => Quality::Flac,
        };
        let format = match s.format {
            wit::Format::Mp3 => AudioFormat::Mp3,
            wit::Format::Flac => AudioFormat::Flac,
        };
        // The same rules as for an extension added by address.
        ensure!(
            s.size > 0 && s.size <= 2 << 30,
            "{}: size {} out of bounds",
            self.inner.manifest.name,
            s.size
        );
        ensure!(
            quality <= wanted,
            "{}: answered a higher quality than asked",
            self.inner.manifest.name
        );
        ensure!(
            s.handle.len() <= 4096,
            "{}: handle too long",
            self.inner.manifest.name
        );
        Ok(Some(RemoteAudio {
            size: s.size,
            format,
            quality,
            fetcher: Arc::new(WasmFetcher {
                inner: self.inner.clone(),
                handle: s.handle,
            }),
        }))
    }
}

struct WasmFetcher {
    inner: Arc<Inner>,
    handle: String,
}

#[async_trait]
impl RangeFetcher for WasmFetcher {
    async fn fetch(&self, start: u64, end: u64) -> Result<Bytes> {
        let handle = &self.handle;
        let data = self
            .inner
            .call(async |i: &mut Instance| {
                i.audio
                    .as_ref()
                    .expect("serves audio")
                    .call_read(&mut i.store, handle, start, end)
                    .await
            })
            .await?;
        ensure!(
            data.len() as u64 == end - start + 1,
            "{}: range {start}-{end} gave {} bytes",
            self.inner.manifest.name,
            data.len()
        );
        Ok(Bytes::from(data))
    }
}

/// Where the packages of installed extensions are kept: `<data>/extensions/<id>.musonic`.
pub fn package_path(data_dir: &Path, id: &str) -> PathBuf {
    data_dir.join("extensions").join(format!("{id}.musonic"))
}

#[cfg(test)]
mod tests;

//! Audio extensions over HTTP: protocol v1 (ADR-030).
//!
//! An extension is a program of its own, in any language, running next to the server (same
//! machine or Docker network). The server asks it for a track, then reads the file by byte
//! ranges, exactly as from a provider built into the binary: the shared segment cache stays in
//! the server. The full reference is `docs/EXTENSIONS.md` and `docs/extensions/audio-v1.yaml`
//! (OpenAPI 3.1).
//!
//! - `GET /.well-known/musonic-extension.json`: the manifest ([`Manifest`]), without a token.
//! - `GET /api/v1/health` → `200 {"status": "ok" | "degraded" | "credentials_expired", …}`.
//! - `POST /api/v1/audio/resolve` with the track → `200` and a session (size, format, quality),
//!   or `204`: "I do not have this track" (the next provider is asked).
//! - `GET /api/v1/audio/sessions/{id}` with `Range: bytes=<start>-<end>` → `206`; `HEAD` → the
//!   size; `DELETE` frees the session.
//!
//! Every request but the manifest carries `Authorization: Bearer <token>`. Errors come as
//! `{"error": {"code": "…", "message": "…"}}`.
//!
//! Compatibility: while the path is `/api/v1/`, the protocol only grows: new optional fields,
//! new capabilities. Both sides ignore fields they do not know. A breaking change would be a
//! `/api/v2/`, with v1 still served for at least 24 months.

use std::{sync::Arc, time::Duration};

use anyhow::{Context, Result, ensure};
use async_trait::async_trait;
use bytes::Bytes;
use reqwest::{StatusCode, header};
use serde::{Deserialize, Serialize};

use super::{
    AudioFormat, AudioProvider, CredentialsExpired, Quality, RangeFetcher, RemoteAudio, TrackQuery,
    conformance::{self, Report},
};

/// The protocol version this server speaks.
pub const PROTOCOL: u32 = 1;
/// The only manifest version so far.
pub const MANIFEST_VERSION: u32 = 1;
pub const MANIFEST_PATH: &str = "/.well-known/musonic-extension.json";
/// The capability of an audio extension.
pub const AUDIO_RESOLVE: &str = "audio.resolve";
/// The largest file an extension may announce (a long FLAC is a few hundred MB).
pub const MAX_SIZE: u64 = 2 * 1024 * 1024 * 1024;

const CONNECT_TIMEOUT: Duration = Duration::from_millis(500);
const MANIFEST_TIMEOUT: Duration = Duration::from_secs(2);
const HEALTH_TIMEOUT: Duration = Duration::from_secs(1);
const RESOLVE_TIMEOUT: Duration = Duration::from_secs(2);
const RANGE_TIMEOUT: Duration = Duration::from_secs(15);

/// What an extension says about itself.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub manifest_version: u32,
    /// Stable and unique, in reverse domain form: `dev.example.my-extension`.
    pub id: String,
    pub name: String,
    /// The extension's own version.
    pub version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub homepage: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub license: Option<String>,
    /// The protocol versions it speaks.
    pub protocol: ProtocolRange,
    /// What it does: `audio.resolve` for now. Unknown names are ignored.
    pub capabilities: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio: Option<AudioManifest>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct ProtocolRange {
    pub min: u32,
    pub max: u32,
}

/// The `audio` part of a manifest.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioManifest {
    /// The catalogue whose track ids it understands (`providerTrackId`), if any.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub namespace: Option<String>,
    /// Whether its files may be imported into the library (true when absent).
    #[serde(default = "yes")]
    pub imports: bool,
}

fn yes() -> bool {
    true
}

impl Manifest {
    /// The manifest of an audio extension speaking protocol v1, to complete as needed.
    pub fn audio(id: &str, name: &str, version: &str) -> Self {
        Self {
            manifest_version: MANIFEST_VERSION,
            id: id.into(),
            name: name.into(),
            version: version.into(),
            description: None,
            author: None,
            homepage: None,
            license: None,
            protocol: ProtocolRange {
                min: PROTOCOL,
                max: PROTOCOL,
            },
            capabilities: vec![AUDIO_RESOLVE.into()],
            audio: Some(AudioManifest {
                namespace: None,
                imports: true,
            }),
        }
    }

    /// Checks what the server relies on. Unknown fields and capabilities are fine.
    pub fn validate(&self) -> Result<()> {
        ensure!(
            self.manifest_version == MANIFEST_VERSION,
            "manifestVersion {} (this server reads {MANIFEST_VERSION})",
            self.manifest_version
        );
        ensure!(
            valid_id(&self.id),
            "id {:?}: reverse domain form expected",
            self.id
        );
        ensure!(
            !self.name.trim().is_empty() && self.name.chars().count() <= 80,
            "name: 1 to 80 characters"
        );
        ensure!(
            !self.version.trim().is_empty() && self.version.len() <= 40,
            "version: 1 to 40 characters"
        );
        ensure!(
            self.protocol.min <= PROTOCOL && PROTOCOL <= self.protocol.max,
            "protocol {}-{}: this server speaks {PROTOCOL}",
            self.protocol.min,
            self.protocol.max
        );
        ensure!(
            self.capabilities.iter().any(|c| c == AUDIO_RESOLVE),
            "no {AUDIO_RESOLVE:?} capability"
        );
        if let Some(ns) = self.audio.as_ref().and_then(|a| a.namespace.as_deref()) {
            ensure!(
                !ns.is_empty()
                    && ns.len() <= 40
                    && ns.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'),
                "audio.namespace {ns:?}: letters, digits and dashes"
            );
        }
        Ok(())
    }
}

fn valid_id(id: &str) -> bool {
    let parts: Vec<&str> = id.split('.').collect();
    id.len() <= 100
        && parts.len() >= 2
        && parts.iter().all(|p| {
            !p.is_empty()
                && p.bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        })
}

/// The track, as sent to an extension.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveTrack {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider_track_id: Option<String>,
    pub title: String,
    #[serde(default)]
    pub artists: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub album: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub isrc: Option<String>,
    #[serde(default)]
    pub duration_seconds: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wanted {
    /// The best quality wanted: answer this one or lower.
    pub quality: Quality,
    /// The formats the server accepts.
    #[serde(default = "all_formats")]
    pub formats: Vec<AudioFormat>,
}

fn all_formats() -> Vec<AudioFormat> {
    vec![AudioFormat::Mp3, AudioFormat::Flac]
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveRequest {
    /// Unique per request, for the extension's logs.
    #[serde(default)]
    pub request_id: String,
    pub track: ResolveTrack,
    pub wanted: Wanted,
}

/// What an extension answers when it has the track.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveAnswer {
    pub session_id: String,
    /// Exact size in bytes, stable for the whole session.
    pub size: u64,
    pub format: AudioFormat,
    pub quality: Quality,
}

/// `GET /api/v1/health`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Health {
    /// `ok`, `degraded` or `credentials_expired`; other values are read as `degraded`.
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

/// An error body: `{"error": {"code": …, "message": …}}`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ErrorBody {
    pub error: ErrorDetail,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ErrorDetail {
    /// `unauthorized`, `bad_request`, `credentials_expired`, `rate_limited`, `unavailable`,
    /// `not_found`… Unknown codes are read as a failure.
    pub code: String,
    #[serde(default)]
    pub message: String,
}

impl From<&TrackQuery> for ResolveTrack {
    fn from(t: &TrackQuery) -> Self {
        Self {
            provider_track_id: t.provider_id.clone(),
            title: t.title.clone(),
            artists: t.artists.clone(),
            album: t.album.clone(),
            isrc: t.isrc.clone(),
            duration_seconds: t.duration,
        }
    }
}

impl From<ResolveTrack> for TrackQuery {
    fn from(t: ResolveTrack) -> Self {
        Self {
            provider_id: t.provider_track_id,
            title: t.title,
            artists: t.artists,
            album: t.album,
            isrc: t.isrc,
            duration: t.duration_seconds,
        }
    }
}

/// An extension the server talks to: an [`AudioProvider`] like any other.
pub struct HttpExtension {
    http: reqwest::Client,
    base: String,
    token: String,
    manifest: Manifest,
    id: &'static str,
    name: &'static str,
    namespace: Option<&'static str>,
    /// The last resolve times, for the console.
    latencies: std::sync::Mutex<std::collections::VecDeque<Duration>>,
}

/// How many resolve times are kept per extension.
const LATENCIES_KEPT: usize = 200;

/// A `&'static str` per distinct value: provider ids and names live as long as the server, and
/// an extension rebuilt (enabled again, reordered) gets the same one back.
fn intern(value: String) -> &'static str {
    static ALL: std::sync::Mutex<std::collections::BTreeSet<&'static str>> =
        std::sync::Mutex::new(std::collections::BTreeSet::new());
    let mut all = ALL.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(known) = all.get(value.as_str()) {
        return known;
    }
    let leaked: &'static str = Box::leak(value.into_boxed_str());
    all.insert(leaked);
    leaked
}

/// The state of an extension, as the console shows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Probe {
    Ok,
    Degraded(String),
    CredentialsExpired(String),
    /// The extension does not accept the server's token (not set on its side yet?).
    TokenRefused,
    Unreachable(String),
}

/// A new token for an extension: 32 random bytes, hex.
pub fn new_token() -> String {
    use rand::RngCore;
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    hex::encode(bytes)
}

fn client(reuse: bool) -> Result<reqwest::Client> {
    let mut http = reqwest::Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        // The address the administrator typed is the only one called.
        .redirect(reqwest::redirect::Policy::none())
        .tcp_nodelay(true)
        .no_proxy();
    if !reuse {
        http = http.pool_max_idle_per_host(0);
    }
    Ok(http.build()?)
}

/// The provider id of the extension `manifest_id`, as in the health alerts.
pub fn provider_id(manifest_id: &str) -> String {
    format!("extension:{manifest_id}")
}

/// The address of an extension, checked and without its trailing `/`.
pub fn base_url(base: &str) -> Result<String> {
    let base = base.trim().trim_end_matches('/');
    let url = reqwest::Url::parse(base).with_context(|| format!("address {base:?}"))?;
    ensure!(
        matches!(url.scheme(), "http" | "https"),
        "address {base:?}: http or https"
    );
    Ok(base.to_owned())
}

/// Reads and checks the manifest of the extension at the address an administrator typed.
/// Returns the address as kept (checked, without a trailing `/`) and the manifest.
pub async fn fetch_manifest(address: &str) -> Result<(String, Manifest)> {
    let base = base_url(address)?;
    let manifest = read_manifest(&client(true)?, &base).await?;
    Ok((base, manifest))
}

/// Reads and checks the manifest at `base`.
pub async fn read_manifest(http: &reqwest::Client, base: &str) -> Result<Manifest> {
    let res = http
        .get(format!("{base}{MANIFEST_PATH}"))
        .timeout(MANIFEST_TIMEOUT)
        .send()
        .await
        .with_context(|| format!("no extension answers at {base}"))?;
    ensure!(
        res.status() == StatusCode::OK,
        "manifest: HTTP {}",
        res.status()
    );
    let manifest: Manifest = res.json().await.context("manifest: not valid JSON")?;
    manifest.validate().context("manifest")?;
    Ok(manifest)
}

/// Reads the error body of a failed answer, if it has one.
async fn failure(res: reqwest::Response, what: &str) -> anyhow::Error {
    let status = res.status();
    let detail = res.json::<ErrorBody>().await.ok().map(|b| b.error);
    match detail {
        Some(d) if d.code == "credentials_expired" => CredentialsExpired(d.message).into(),
        Some(d) => anyhow::anyhow!("{what}: HTTP {status}, {}: {}", d.code, d.message),
        None if status == StatusCode::UNAUTHORIZED => {
            anyhow::anyhow!("{what}: the extension refused the token")
        }
        None => anyhow::anyhow!("{what}: HTTP {status}"),
    }
}

impl HttpExtension {
    /// Connects to the extension at `base` (such as `http://my-extension:8080`): reads and
    /// checks its manifest.
    pub async fn connect(base: &str, token: &str) -> Result<Self> {
        Self::build(base, token, true).await
    }

    /// Opens a new connection for every request: only to measure that cost (benchmark).
    #[doc(hidden)]
    pub async fn without_connection_reuse(base: &str, token: &str) -> Result<Self> {
        Self::build(base, token, false).await
    }

    async fn build(base: &str, token: &str, reuse: bool) -> Result<Self> {
        let base = base_url(base)?;
        let http = client(reuse)?;
        let manifest = read_manifest(&http, &base).await?;
        Self::assemble(http, base, token, manifest)
    }

    /// An extension from a manifest read earlier: no request, the server starts without waiting
    /// for its extensions.
    pub fn from_manifest(base: &str, token: &str, manifest: Manifest) -> Result<Self> {
        manifest.validate()?;
        Self::assemble(client(true)?, base_url(base)?, token, manifest)
    }

    fn assemble(
        http: reqwest::Client,
        base: String,
        token: &str,
        manifest: Manifest,
    ) -> Result<Self> {
        let id = intern(provider_id(&manifest.id));
        let name = intern(manifest.name.clone());
        let namespace = manifest
            .audio
            .as_ref()
            .and_then(|a| a.namespace.clone())
            .map(intern);
        Ok(Self {
            http,
            base,
            token: token.to_owned(),
            manifest,
            id,
            name,
            namespace,
            latencies: std::sync::Mutex::default(),
        })
    }

    /// How the extension is: its health route, read with the server's token.
    pub async fn probe(&self) -> Probe {
        let res = self
            .http
            .get(format!("{}/api/v1/health", self.base))
            .bearer_auth(&self.token)
            .timeout(HEALTH_TIMEOUT)
            .send()
            .await;
        let res = match res {
            Ok(r) => r,
            Err(e) => return Probe::Unreachable(e.without_url().to_string()),
        };
        match res.status() {
            StatusCode::UNAUTHORIZED => return Probe::TokenRefused,
            StatusCode::OK => {}
            other => return Probe::Unreachable(format!("HTTP {other}")),
        }
        match res.json::<Health>().await {
            Ok(h) => {
                let message = h.message.unwrap_or_default();
                match h.status.as_str() {
                    "ok" => Probe::Ok,
                    "credentials_expired" => Probe::CredentialsExpired(message),
                    _ => Probe::Degraded(message),
                }
            }
            Err(_) => Probe::Unreachable("health: not valid JSON".into()),
        }
    }

    /// Median and 95th percentile of the last resolve times, and how many there are.
    pub fn latency(&self) -> (Option<Duration>, Option<Duration>, usize) {
        let mut times: Vec<Duration> = self
            .latencies
            .lock()
            .map(|l| l.iter().copied().collect())
            .unwrap_or_default();
        if times.is_empty() {
            return (None, None, 0);
        }
        times.sort();
        let at = |p: f64| times[((times.len() - 1) as f64 * p).round() as usize];
        (Some(at(0.5)), Some(at(0.95)), times.len())
    }

    fn record(&self, took: Duration) {
        if let Ok(mut l) = self.latencies.lock() {
            if l.len() == LATENCIES_KEPT {
                l.pop_front();
            }
            l.push_back(took);
        }
    }

    pub fn manifest(&self) -> &Manifest {
        &self.manifest
    }

    /// Asks the extension how it is.
    pub async fn health(&self) -> Result<Health> {
        let res = self
            .http
            .get(format!("{}/api/v1/health", self.base))
            .bearer_auth(&self.token)
            .timeout(HEALTH_TIMEOUT)
            .send()
            .await?;
        if res.status() != StatusCode::OK {
            return Err(failure(res, "health").await);
        }
        res.json().await.context("health: bad answer")
    }

    async fn resolve(&self, track: &TrackQuery, wanted: Quality) -> Result<Option<ResolveAnswer>> {
        let res = self
            .http
            .post(format!("{}/api/v1/audio/resolve", self.base))
            .bearer_auth(&self.token)
            .timeout(RESOLVE_TIMEOUT)
            .json(&ResolveRequest {
                request_id: uuid::Uuid::new_v4().simple().to_string(),
                track: track.into(),
                wanted: Wanted {
                    quality: wanted,
                    formats: all_formats(),
                },
            })
            .send()
            .await?;
        match res.status() {
            StatusCode::NO_CONTENT => return Ok(None),
            StatusCode::OK => {}
            _ => return Err(failure(res, "resolve").await),
        }
        let answer: ResolveAnswer = res.json().await.context("resolve: bad answer")?;
        ensure!(
            answer.size > 0 && answer.size <= MAX_SIZE,
            "resolve: size {} out of bounds",
            answer.size
        );
        ensure!(answer.quality <= wanted, "resolve: better than asked");
        ensure!(
            valid_session_id(&answer.session_id),
            "resolve: bad sessionId"
        );
        Ok(Some(answer))
    }

    fn session_url(&self, id: &str) -> String {
        format!("{}/api/v1/audio/sessions/{id}", self.base)
    }
}

fn valid_session_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

struct SessionFetcher {
    http: reqwest::Client,
    url: String,
    token: String,
}

#[async_trait]
impl RangeFetcher for SessionFetcher {
    async fn fetch(&self, start: u64, end: u64) -> Result<Bytes> {
        let res = self
            .http
            .get(&self.url)
            .bearer_auth(&self.token)
            .header(header::RANGE, format!("bytes={start}-{end}"))
            .timeout(RANGE_TIMEOUT)
            .send()
            .await?;
        if res.status() != StatusCode::PARTIAL_CONTENT {
            return Err(failure(res, &format!("range {start}-{end}")).await);
        }
        let data = res.bytes().await?;
        ensure!(
            data.len() as u64 == end - start + 1,
            "range {start}-{end}: {} bytes",
            data.len()
        );
        Ok(data)
    }
}

impl Drop for SessionFetcher {
    /// The server no longer needs the file: the extension may free it.
    fn drop(&mut self) {
        let Ok(rt) = tokio::runtime::Handle::try_current() else {
            return;
        };
        let req = self
            .http
            .delete(&self.url)
            .bearer_auth(&self.token)
            .timeout(HEALTH_TIMEOUT);
        rt.spawn(async move {
            let _ = req.send().await;
        });
    }
}

#[async_trait]
impl AudioProvider for HttpExtension {
    fn id(&self) -> &'static str {
        self.id
    }

    fn name(&self) -> &'static str {
        self.name
    }

    fn namespace(&self) -> Option<&'static str> {
        self.namespace
    }

    fn imports(&self) -> bool {
        self.manifest.audio.as_ref().is_none_or(|a| a.imports)
    }

    async fn open(&self, track: &TrackQuery, wanted: Quality) -> Result<Option<RemoteAudio>> {
        let started = std::time::Instant::now();
        let answer = self.resolve(track, wanted).await;
        if answer.is_ok() {
            self.record(started.elapsed());
        }
        let Some(answer) = answer? else {
            return Ok(None);
        };
        Ok(Some(RemoteAudio {
            size: answer.size,
            format: answer.format,
            quality: answer.quality,
            fetcher: Arc::new(SessionFetcher {
                http: self.http.clone(),
                url: self.session_url(&answer.session_id),
                token: self.token.clone(),
            }),
        }))
    }
}

/// Checks an extension over HTTP, the way the server will use it: the manifest, the health,
/// the token, then the [`conformance::check`] of every provider, then the session routes.
/// `known` must be a track it can serve. Contract violations are in the report; `Err` only when
/// a request cannot be sent at all.
pub async fn check_http(base: &str, token: &str, known: &TrackQuery) -> Result<Report> {
    let mut report = Report::default();
    let ext = match HttpExtension::connect(base, token).await {
        Ok(ext) => {
            report.push("manifest is valid", Ok(()));
            ext
        }
        Err(e) => {
            report.push("manifest is valid", Err(format!("{e:#}")));
            return Ok(report);
        }
    };
    report.push(
        "health answers \"ok\" within 1 s",
        match ext.health().await {
            Ok(h) if h.status == "ok" => Ok(()),
            Ok(h) => Err(format!(
                "status {:?} {}",
                h.status,
                h.message.unwrap_or_default()
            )),
            Err(e) => Err(format!("{e:#}")),
        },
    );
    let wrong = ext
        .http
        .post(format!("{}/api/v1/audio/resolve", ext.base))
        .bearer_auth(format!("{token}-wrong"))
        .json(&ResolveRequest {
            request_id: "conformance".into(),
            track: known.into(),
            wanted: Wanted {
                quality: Quality::Flac,
                formats: all_formats(),
            },
        })
        .send()
        .await?;
    report.push(
        "a wrong token is refused with 401",
        if wrong.status() == StatusCode::UNAUTHORIZED {
            Ok(())
        } else {
            Err(format!("HTTP {}", wrong.status()))
        },
    );
    // The refused request's connection is the one reused next: an extension that answered
    // without reading the body would now read that body as a request.
    let _ = wrong.bytes().await;
    report.push(
        "the connection still works after a refused request",
        match ext.health().await {
            Ok(_) => Ok(()),
            Err(e) => Err(format!(
                "{e:#} (read the whole request body, even to refuse it)"
            )),
        },
    );

    let unknown = TrackQuery {
        provider_id: Some(format!(
            "musonic-conformance-{}",
            uuid::Uuid::new_v4().simple()
        )),
        title: format!("Musonic conformance {}", uuid::Uuid::new_v4().simple()),
        artists: vec!["Nobody".into()],
        album: None,
        isrc: None,
        duration: 1,
    };
    let common = conformance::check(&ext, known, &unknown).await?;
    let passed = common.passed();
    report.checks.extend(common.checks);
    if !passed {
        return Ok(report);
    }

    let Some(answer) = ext.resolve(known, Quality::Flac).await? else {
        report.push("the known track resolves again", Err("204".into()));
        return Ok(report);
    };
    let url = ext.session_url(&answer.session_id);
    let head = ext.http.head(&url).bearer_auth(token).send().await?;
    report.push(
        "HEAD gives the size",
        match head
            .headers()
            .get(header::CONTENT_LENGTH)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.parse::<u64>().ok())
        {
            Some(n) if head.status() == StatusCode::OK && n == answer.size => Ok(()),
            other => Err(format!("HTTP {}, Content-Length {other:?}", head.status())),
        },
    );
    let beyond = ext
        .http
        .get(&url)
        .bearer_auth(token)
        .header(
            header::RANGE,
            format!("bytes={}-{}", answer.size, answer.size + 10),
        )
        .send()
        .await?;
    report.push(
        "a range past the end gives 416",
        if beyond.status() == StatusCode::RANGE_NOT_SATISFIABLE {
            Ok(())
        } else {
            Err(format!("HTTP {}", beyond.status()))
        },
    );
    let freed = ext.http.delete(&url).bearer_auth(token).send().await?;
    let after = ext
        .http
        .get(&url)
        .bearer_auth(token)
        .header(header::RANGE, "bytes=0-0")
        .send()
        .await?;
    report.push(
        "DELETE frees the session (then 404)",
        if freed.status().is_success() && after.status() == StatusCode::NOT_FOUND {
            Ok(())
        } else {
            Err(format!(
                "DELETE HTTP {}, then HTTP {}",
                freed.status(),
                after.status()
            ))
        },
    );
    let mut worst = Duration::ZERO;
    for _ in 0..10 {
        let t = std::time::Instant::now();
        let _ = ext.resolve(known, Quality::Flac).await;
        worst = worst.max(t.elapsed());
    }
    report.push(
        "resolves within 2 s (10 times)",
        if worst < RESOLVE_TIMEOUT {
            Ok(())
        } else {
            Err(format!("slowest: {worst:?}"))
        },
    );
    Ok(report)
}

/// The reference extension: serves any [`AudioProvider`] over the protocol. The Rust example
/// (`examples/folder_extension.rs`) is built on it.
pub mod reference {
    use std::{
        collections::HashMap,
        sync::{Arc, Mutex},
    };

    use axum::{
        Json, Router,
        extract::{Path, State, rejection::JsonRejection},
        http::{HeaderMap, Method, StatusCode, header},
        response::{IntoResponse, Response},
        routing::{get, post},
    };

    use super::{
        ErrorBody, ErrorDetail, Health, MANIFEST_PATH, Manifest, ResolveAnswer, ResolveRequest,
    };
    use crate::providers::{AudioProvider, CredentialsExpired, RemoteAudio};

    struct Ext {
        provider: Arc<dyn AudioProvider>,
        token: Arc<std::sync::RwLock<String>>,
        manifest: Manifest,
        sessions: Mutex<HashMap<String, RemoteAudio>>,
    }

    /// The extension's routes, for `provider`, accepting `token`.
    pub fn router(provider: Arc<dyn AudioProvider>, token: &str, manifest: Manifest) -> Router {
        router_with_token(
            provider,
            Arc::new(std::sync::RwLock::new(token.to_owned())),
            manifest,
        )
    }

    /// The same, with a token that can change while it runs (given by the server's console).
    pub fn router_with_token(
        provider: Arc<dyn AudioProvider>,
        token: Arc<std::sync::RwLock<String>>,
        manifest: Manifest,
    ) -> Router {
        let ext = Arc::new(Ext {
            provider,
            token,
            manifest,
            sessions: Mutex::default(),
        });
        Router::new()
            .route(MANIFEST_PATH, get(manifest_of))
            .route("/api/v1/health", get(health))
            .route("/api/v1/audio/resolve", post(resolve))
            .route(
                "/api/v1/audio/sessions/{id}",
                get(read).head(read).delete(free),
            )
            .with_state(ext)
    }

    fn error(status: StatusCode, code: &str, message: impl Into<String>) -> Response {
        (
            status,
            Json(ErrorBody {
                error: ErrorDetail {
                    code: code.into(),
                    message: message.into(),
                },
            }),
        )
            .into_response()
    }

    fn authorized(ext: &Ext, headers: &HeaderMap) -> Result<(), Box<Response>> {
        let ok = headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "))
            .is_some_and(|t| ext.token.read().is_ok_and(|token| t == *token));
        if ok {
            Ok(())
        } else {
            Err(Box::new(error(
                StatusCode::UNAUTHORIZED,
                "unauthorized",
                "bad token",
            )))
        }
    }

    async fn manifest_of(State(ext): State<Arc<Ext>>) -> Json<Manifest> {
        Json(ext.manifest.clone())
    }

    async fn health(State(ext): State<Arc<Ext>>, headers: HeaderMap) -> Response {
        if let Err(r) = authorized(&ext, &headers) {
            return *r;
        }
        Json(Health {
            status: "ok".into(),
            message: None,
        })
        .into_response()
    }

    async fn resolve(
        State(ext): State<Arc<Ext>>,
        headers: HeaderMap,
        body: Result<Json<ResolveRequest>, JsonRejection>,
    ) -> Response {
        if let Err(r) = authorized(&ext, &headers) {
            return *r;
        }
        let Json(req) = match body {
            Ok(b) => b,
            Err(e) => return error(StatusCode::BAD_REQUEST, "bad_request", e.body_text()),
        };
        match ext
            .provider
            .open(&req.track.into(), req.wanted.quality)
            .await
        {
            Ok(None) => StatusCode::NO_CONTENT.into_response(),
            Ok(Some(audio)) if !req.wanted.formats.contains(&audio.format) => {
                StatusCode::NO_CONTENT.into_response()
            }
            Err(e) if e.is::<CredentialsExpired>() => error(
                StatusCode::SERVICE_UNAVAILABLE,
                "credentials_expired",
                e.to_string(),
            ),
            Err(e) => error(StatusCode::BAD_GATEWAY, "unavailable", format!("{e:#}")),
            Ok(Some(audio)) => {
                let answer = ResolveAnswer {
                    session_id: uuid::Uuid::new_v4().simple().to_string(),
                    size: audio.size,
                    format: audio.format,
                    quality: audio.quality,
                };
                ext.sessions
                    .lock()
                    .unwrap()
                    .insert(answer.session_id.clone(), audio);
                Json(answer).into_response()
            }
        }
    }

    /// `None`: no `Range`. `Some(None)`: a range it cannot serve. `bytes=<start>-<end>` or
    /// `bytes=<start>-`, within the file.
    fn range(headers: &HeaderMap, size: u64) -> Option<Option<(u64, u64)>> {
        let value = headers.get(header::RANGE)?;
        let spec = value.to_str().ok().and_then(|v| v.strip_prefix("bytes="));
        let parsed = spec.and_then(|spec| {
            let (a, b) = spec.split_once('-')?;
            let start: u64 = a.parse().ok()?;
            let end = if b.is_empty() {
                size - 1
            } else {
                b.parse::<u64>().ok()?.min(size - 1)
            };
            (start <= end).then_some((start, end))
        });
        Some(parsed)
    }

    async fn read(
        State(ext): State<Arc<Ext>>,
        method: Method,
        Path(id): Path<String>,
        headers: HeaderMap,
    ) -> Response {
        if let Err(r) = authorized(&ext, &headers) {
            return *r;
        }
        let Some((size, format, fetcher)) = ext
            .sessions
            .lock()
            .unwrap()
            .get(&id)
            .map(|a| (a.size, a.format, a.fetcher.clone()))
        else {
            return error(StatusCode::NOT_FOUND, "not_found", "no such session");
        };
        if method == Method::HEAD {
            return (
                StatusCode::OK,
                [
                    (header::CONTENT_TYPE, format.mime().to_owned()),
                    (header::CONTENT_LENGTH, size.to_string()),
                    (header::ACCEPT_RANGES, "bytes".to_owned()),
                ],
            )
                .into_response();
        }
        let (start, end, partial) = match range(&headers, size) {
            None => (0, size - 1, false),
            Some(Some((start, end))) => (start, end, true),
            Some(None) => {
                return (
                    StatusCode::RANGE_NOT_SATISFIABLE,
                    [(header::CONTENT_RANGE, format!("bytes */{size}"))],
                )
                    .into_response();
            }
        };
        match fetcher.fetch(start, end).await {
            Ok(data) if partial => (
                StatusCode::PARTIAL_CONTENT,
                [
                    (header::CONTENT_TYPE, format.mime().to_owned()),
                    (header::CONTENT_RANGE, format!("bytes {start}-{end}/{size}")),
                ],
                data,
            )
                .into_response(),
            Ok(data) => (
                StatusCode::OK,
                [(header::CONTENT_TYPE, format.mime().to_owned())],
                data,
            )
                .into_response(),
            Err(e) => error(StatusCode::BAD_GATEWAY, "unavailable", format!("{e:#}")),
        }
    }

    async fn free(
        State(ext): State<Arc<Ext>>,
        Path(id): Path<String>,
        headers: HeaderMap,
    ) -> Response {
        if let Err(r) = authorized(&ext, &headers) {
            return *r;
        }
        ext.sessions.lock().unwrap().remove(&id);
        StatusCode::NO_CONTENT.into_response()
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::{
        AUDIO_RESOLVE, AudioManifest, HttpExtension, MANIFEST_VERSION, Manifest, PROTOCOL,
        ProtocolRange, check_http, reference,
    };
    use crate::providers::{
        AudioFormat, AudioProvider, CredentialsExpired, MemoryProvider, Quality, RemoteAudio,
        TrackQuery,
    };

    fn manifest() -> Manifest {
        Manifest {
            manifest_version: MANIFEST_VERSION,
            id: "dev.musonic.test".into(),
            name: "Test".into(),
            version: "1.0.0".into(),
            description: None,
            author: None,
            homepage: None,
            license: None,
            protocol: ProtocolRange {
                min: PROTOCOL,
                max: PROTOCOL,
            },
            capabilities: vec![AUDIO_RESOLVE.into()],
            audio: Some(AudioManifest {
                namespace: Some("test".into()),
                imports: false,
            }),
        }
    }

    async fn serve(router: axum::Router) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, router).await });
        format!("http://{addr}")
    }

    fn track(id: &str) -> TrackQuery {
        TrackQuery {
            provider_id: Some(id.into()),
            title: "Song".into(),
            artists: vec!["Artist".into()],
            album: None,
            isrc: None,
            duration: 200,
        }
    }

    fn data() -> Vec<u8> {
        (0..3_000_000u32).map(|i| (i % 251) as u8).collect()
    }

    #[tokio::test]
    async fn an_extension_serves_like_a_built_in_provider() {
        let data = data();
        let inner = Arc::new(MemoryProvider::default().with(
            "t1",
            data.clone(),
            AudioFormat::Mp3,
            Quality::Mp3_320,
        ));
        let base = serve(reference::router(inner, "secret", manifest())).await;
        let ext = HttpExtension::connect(&base, "secret").await.unwrap();
        assert_eq!(ext.id(), "extension:dev.musonic.test");
        assert_eq!(ext.name(), "Test");
        assert_eq!(ext.namespace(), Some("test"));
        assert!(!ext.imports(), "from the manifest");

        let audio = ext
            .open(&track("t1"), Quality::Flac)
            .await
            .unwrap()
            .expect("found");
        assert_eq!(audio.size, data.len() as u64);
        assert_eq!(audio.quality, Quality::Mp3_320);
        let part = audio.fetcher.fetch(1_048_576, 2_097_151).await.unwrap();
        assert_eq!(&part[..], &data[1_048_576..=2_097_151]);
        assert!(
            ext.open(&track("absent"), Quality::Flac)
                .await
                .unwrap()
                .is_none()
        );

        let wrong = HttpExtension::connect(&base, "not the token")
            .await
            .unwrap();
        let err = wrong
            .open(&track("t1"), Quality::Flac)
            .await
            .err()
            .expect("an error");
        assert!(err.to_string().contains("unauthorized"), "{err:#}");
    }

    #[tokio::test]
    async fn the_reference_extension_passes_the_http_checks() {
        let inner = Arc::new(MemoryProvider::default().with(
            "t1",
            data(),
            AudioFormat::Flac,
            Quality::Flac,
        ));
        let base = serve(reference::router(inner, "secret", manifest())).await;
        let report = check_http(&base, "secret", &track("t1")).await.unwrap();
        assert!(report.passed(), "{report}");
        assert!(report.checks.len() >= 15, "{report}");
    }

    #[tokio::test]
    async fn manifests_are_checked() {
        let mut m = manifest();
        assert!(m.validate().is_ok());
        m.id = "NoDots".into();
        assert!(m.validate().is_err());
        let mut m = manifest();
        m.protocol = ProtocolRange { min: 2, max: 3 };
        assert!(m.validate().is_err(), "a v2-only extension");
        let mut m = manifest();
        m.capabilities = vec!["playlist.import".into()];
        assert!(m.validate().is_err(), "not an audio extension");
        // Unknown fields and capabilities are ignored: the protocol only grows.
        let json = r#"{"manifestVersion":1,"id":"dev.x.y","name":"Y","version":"0.1",
            "protocol":{"min":1,"max":4},"capabilities":["audio.resolve","future.thing"],
            "somethingNew":{"a":1}}"#;
        let m: Manifest = serde_json::from_str(json).unwrap();
        assert!(m.validate().is_ok());
        assert!(m.audio.is_none());
        // Nothing at the address, or not an HTTP address.
        assert!(
            HttpExtension::connect("http://127.0.0.1:9", "t")
                .await
                .is_err()
        );
        assert!(HttpExtension::connect("ftp://x", "t").await.is_err());
    }

    #[tokio::test]
    async fn expired_credentials_reach_the_server_as_such() {
        struct Expired;
        #[async_trait::async_trait]
        impl AudioProvider for Expired {
            fn id(&self) -> &'static str {
                "expired"
            }
            async fn open(
                &self,
                _: &TrackQuery,
                _: Quality,
            ) -> anyhow::Result<Option<RemoteAudio>> {
                Err(CredentialsExpired("renew the key".into()).into())
            }
        }
        let base = serve(reference::router(Arc::new(Expired), "s", manifest())).await;
        let ext = HttpExtension::connect(&base, "s").await.unwrap();
        let err = ext
            .open(&track("t1"), Quality::Flac)
            .await
            .err()
            .expect("an error");
        assert!(err.is::<CredentialsExpired>(), "{err:#}");
    }
}

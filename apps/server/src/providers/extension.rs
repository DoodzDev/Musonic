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
/// A Settings page, drawn by the console from the manifest's `settings` fields (ADR-032 §4).
pub const SETTINGS: &str = "settings";
/// Reads playlists at the addresses of the manifest's `playlists.urlPatterns` (ADR-032 §5).
pub const PLAYLISTS_IMPORT: &str = "playlists.import";
/// Gives the server its own token when it is added: nothing to copy (ADR-032 §6).
pub const AUTH_REGISTER: &str = "auth.register";
/// Settings fields a manifest may declare.
pub const MAX_SETTINGS: usize = 20;
/// The largest file an extension may announce (a long FLAC is a few hundred MB).
pub const MAX_SIZE: u64 = 2 * 1024 * 1024 * 1024;

const CONNECT_TIMEOUT: Duration = Duration::from_millis(500);
const MANIFEST_TIMEOUT: Duration = Duration::from_secs(2);
const HEALTH_TIMEOUT: Duration = Duration::from_secs(1);
const RESOLVE_TIMEOUT: Duration = Duration::from_secs(2);
const RANGE_TIMEOUT: Duration = Duration::from_secs(15);

/// A language as extensions receive it: the lowercase primary code of a tag (`fr-FR` → `fr`),
/// empty when there is none or it is not one.
pub fn language_code(tag: &str) -> String {
    let code = tag
        .split([',', ';'])
        .next()
        .unwrap_or_default()
        .split(['-', '_'])
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    if (2..=8).contains(&code.len()) && code.bytes().all(|b| b.is_ascii_lowercase()) {
        code
    } else {
        String::new()
    }
}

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
    /// What an extension shipped as a file (`.musonic`, ADR-032) may reach; shown to the
    /// administrator before it is installed. Ignored for an extension added by address.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub permissions: Option<Permissions>,
    /// The fields of its Settings page (capability `settings`), in order.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub settings: Vec<SettingField>,
    /// The playlists it reads (capability `playlists.import`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub playlists: Option<PlaylistsManifest>,
    /// Its name, description and license in other languages, by language code (`fr`, `en`…);
    /// the fields above are the default. Added in server 1.5: older servers ignore it.
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub translations: std::collections::BTreeMap<String, Translation>,
}

/// What a manifest says in one more language.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Translation {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub license: Option<String>,
}

/// A text of the manifest: one for every language, or one per language (`{"fr": …, "en": …}`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(untagged)]
pub enum Text {
    Plain(String),
    ByLanguage(std::collections::BTreeMap<String, String>),
}

impl Text {
    fn valid(&self, max: usize) -> bool {
        let ok = |t: &String| !t.trim().is_empty() && t.chars().count() <= max;
        match self {
            Text::Plain(t) => ok(t),
            Text::ByLanguage(m) => {
                !m.is_empty() && m.len() <= 20 && m.iter().all(|(k, v)| k.len() <= 10 && ok(v))
            }
        }
    }
}

/// The kind of a settings field, which decides how the console draws it.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SettingType {
    Text,
    /// Masked, kept sealed, never sent back to the console once saved.
    Secret,
    Number,
    Boolean,
    Select,
    Url,
}

/// A choice of a `select` field.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SettingOption {
    pub value: String,
    pub label: Text,
}

/// A field of an extension's Settings page.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingField {
    /// Letters, digits, `_` and `-`; what the extension receives.
    pub key: String,
    pub label: Text,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub help: Option<Text>,
    #[serde(rename = "type")]
    pub kind: SettingType,
    #[serde(default)]
    pub required: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<SettingOption>,
}

impl SettingField {
    /// Whether `value` fits this field (an empty value: not set).
    pub fn accepts(&self, value: &str) -> std::result::Result<(), String> {
        if value.is_empty() {
            return if self.required {
                Err("required".into())
            } else {
                Ok(())
            };
        }
        if value.len() > 4096 {
            return Err("too long (4096 bytes at most)".into());
        }
        match self.kind {
            SettingType::Number if value.parse::<f64>().is_err() => {
                Err("a number is expected".into())
            }
            SettingType::Boolean if value != "true" && value != "false" => {
                Err("true or false is expected".into())
            }
            SettingType::Select if !self.options.iter().any(|o| o.value == value) => {
                Err("not one of the choices".into())
            }
            SettingType::Url
                if !(value.starts_with("https://") || value.starts_with("http://")) =>
            {
                Err("an http(s) address is expected".into())
            }
            _ => Ok(()),
        }
    }
}

/// The `playlists` part of a manifest.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistsManifest {
    /// Addresses it reads, `*` standing for any characters but none of `/?#` at the end of a
    /// pattern, or anything inside one: `https://open.spotify.com/playlist/*`.
    pub url_patterns: Vec<String>,
}

impl PlaylistsManifest {
    /// Whether the extension reads `url`.
    pub fn reads(&self, url: &str) -> bool {
        self.url_patterns.iter().any(|p| glob(p, url))
    }
}

/// `*` matches any run of characters (none of them a space).
fn glob(pattern: &str, text: &str) -> bool {
    if text.contains(char::is_whitespace) {
        return false;
    }
    let parts: Vec<&str> = pattern.split('*').collect();
    let (first, rest) = parts.split_first().expect("split gives one part at least");
    let Some(mut left) = text.strip_prefix(first) else {
        return false;
    };
    for (i, part) in rest.iter().enumerate() {
        let last = i == rest.len() - 1;
        if last {
            return left.ends_with(part) && (part.is_empty() || left.len() >= part.len());
        }
        match left.find(part) {
            Some(at) => left = &left[at + part.len()..],
            None => return false,
        }
    }
    left.is_empty()
}

/// The `permissions` part of a manifest.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Permissions {
    /// Domains it may call (`api.example.org`, or `*.example.org` for every subdomain); any
    /// other address is refused by the server.
    #[serde(default)]
    pub network: Vec<String>,
}

impl Permissions {
    /// Whether `host` is one of the declared domains.
    pub fn allows(&self, host: &str) -> bool {
        let host = host.trim_end_matches('.').to_ascii_lowercase();
        self.network.iter().any(|d| match d.strip_prefix("*.") {
            Some(parent) => host.ends_with(&format!(".{parent}")),
            None => host == *d,
        })
    }
}

/// A domain as a manifest may declare it.
fn valid_domain(d: &str) -> bool {
    let name = d.strip_prefix("*.").unwrap_or(d);
    let labels: Vec<&str> = name.split('.').collect();
    d.len() <= 253
        && labels.len() >= 2
        && labels.iter().all(|l| {
            !l.is_empty()
                && l.len() <= 63
                && !l.starts_with('-')
                && !l.ends_with('-')
                && l.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        })
        // A name, not an address: an IP literal would skip the domain check.
        && !labels.last().is_some_and(|l| l.bytes().all(|b| b.is_ascii_digit()))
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
            permissions: None,
            settings: Vec::new(),
            playlists: None,
            translations: Default::default(),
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
            self.translations.len() <= 20,
            "translations: at most 20 languages"
        );
        for (lang, t) in &self.translations {
            ensure!(
                language_code(lang) == *lang,
                "translations: {lang:?} is not a lowercase language code (fr, en…)"
            );
            ensure!(
                t.name
                    .as_ref()
                    .is_none_or(|n| !n.trim().is_empty() && n.chars().count() <= 80),
                "translations.{lang}.name: 1 to 80 characters"
            );
            ensure!(
                t.description
                    .as_ref()
                    .is_none_or(|d| d.chars().count() <= 500)
                    && t.license.as_ref().is_none_or(|l| l.chars().count() <= 80),
                "translations.{lang}: description up to 500 characters, license up to 80"
            );
        }
        ensure!(
            self.protocol.min <= PROTOCOL && PROTOCOL <= self.protocol.max,
            "protocol {}-{}: this server speaks {PROTOCOL}",
            self.protocol.min,
            self.protocol.max
        );
        ensure!(
            self.has(AUDIO_RESOLVE) || self.has(PLAYLISTS_IMPORT),
            "no {AUDIO_RESOLVE:?} or {PLAYLISTS_IMPORT:?} capability"
        );
        ensure!(
            self.settings.len() <= MAX_SETTINGS,
            "settings: at most {MAX_SETTINGS} fields"
        );
        ensure!(
            self.settings.is_empty() || self.has(SETTINGS),
            "settings fields without the {SETTINGS:?} capability"
        );
        let mut keys = std::collections::BTreeSet::new();
        for f in &self.settings {
            ensure!(
                !f.key.is_empty()
                    && f.key.len() <= 40
                    && f.key
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'),
                "settings key {:?}: letters, digits, _ and -",
                f.key
            );
            ensure!(
                keys.insert(f.key.as_str()),
                "settings key {:?} twice",
                f.key
            );
            ensure!(
                f.label.valid(80),
                "settings {:?}: label of 1 to 80 characters",
                f.key
            );
            ensure!(
                f.help.as_ref().is_none_or(|h| h.valid(500)),
                "settings {:?}: help of 1 to 500 characters",
                f.key
            );
            ensure!(
                (f.kind == SettingType::Select) == !f.options.is_empty(),
                "settings {:?}: options are for a select field, which needs them",
                f.key
            );
            ensure!(
                f.options.len() <= 50
                    && f.options
                        .iter()
                        .all(|o| o.label.valid(80) && o.value.len() <= 200),
                "settings {:?}: at most 50 options, labels of 1 to 80 characters",
                f.key
            );
            if let Some(d) = &f.default {
                ensure!(
                    f.kind != SettingType::Secret,
                    "settings {:?}: a secret has no default",
                    f.key
                );
                f.accepts(d)
                    .map_err(|e| anyhow::anyhow!("settings {:?}: default {e}", f.key))?;
            }
        }
        if self.has(PLAYLISTS_IMPORT) {
            let p = self
                .playlists
                .as_ref()
                .filter(|p| !p.url_patterns.is_empty())
                .context("playlists.import without playlists.urlPatterns")?;
            ensure!(
                p.url_patterns.len() <= 20,
                "playlists.urlPatterns: at most 20"
            );
            for u in &p.url_patterns {
                let host = u
                    .strip_prefix("https://")
                    .and_then(|r| r.split('/').next())
                    .unwrap_or("");
                ensure!(
                    u.len() <= 300
                        && !host.contains('*')
                        && valid_domain(host)
                        && !u.contains(char::is_whitespace),
                    "playlists.urlPatterns {u:?}: https://<domain>/… expected (no * in the domain)"
                );
            }
        }
        if let Some(ns) = self.audio.as_ref().and_then(|a| a.namespace.as_deref()) {
            ensure!(
                !ns.is_empty()
                    && ns.len() <= 40
                    && ns.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'),
                "audio.namespace {ns:?}: letters, digits and dashes"
            );
        }
        if let Some(p) = &self.permissions {
            ensure!(
                p.network.len() <= 20,
                "permissions.network: at most 20 domains"
            );
            for d in &p.network {
                ensure!(
                    valid_domain(d),
                    "permissions.network {d:?}: a domain name such as api.example.org or *.example.org"
                );
            }
        }
        Ok(())
    }
}

impl Manifest {
    /// Its translation into `language` (a tag, `fr-FR` reads as `fr`), if it has one.
    fn translation(&self, language: &str) -> Option<&Translation> {
        self.translations.get(&language_code(language))
    }

    /// Its name in `language`, or its default name.
    pub fn name_in(&self, language: &str) -> String {
        self.translation(language)
            .and_then(|t| t.name.clone())
            .unwrap_or_else(|| self.name.clone())
    }

    /// Its description in `language`, or its default one.
    pub fn description_in(&self, language: &str) -> Option<String> {
        self.translation(language)
            .and_then(|t| t.description.clone())
            .or_else(|| self.description.clone())
    }

    /// Its license as said in `language`, or as given.
    pub fn license_in(&self, language: &str) -> Option<String> {
        self.translation(language)
            .and_then(|t| t.license.clone())
            .or_else(|| self.license.clone())
    }

    /// Whether it declares the capability `name`.
    pub fn has(&self, name: &str) -> bool {
        self.capabilities.iter().any(|c| c == name)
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
    /// The Settings values last saved (the extension keeps its own copy).
    settings: std::sync::Mutex<Vec<(String, String)>>,
    /// When they were last given to it, unchecked (none: to give again).
    given: std::sync::Mutex<Option<std::time::Instant>>,
}

/// `PUT /api/v1/settings` (capability `settings`, ADR-032 §4).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SettingsRequest {
    /// Every field of the manifest, an empty string when not set.
    pub values: std::collections::BTreeMap<String, String>,
    /// Make sure they work (an account: that its service accepts it), not only keep them.
    pub check: bool,
}

/// A value refused, in a `422 invalid_settings` answer: `{"error": {…, "fields": [...]}}`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FieldErrorBody {
    pub key: String,
    pub message: String,
}

#[derive(Debug, Clone, Deserialize)]
struct InvalidSettings {
    error: InvalidSettingsDetail,
}

#[derive(Debug, Clone, Deserialize)]
struct InvalidSettingsDetail {
    #[serde(default)]
    message: String,
    #[serde(default)]
    fields: Vec<FieldErrorBody>,
}

/// `POST /api/v1/playlists/read` (capability `playlists.import`, ADR-032 §5).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlaylistRequest {
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistAnswer {
    pub name: String,
    pub tracks: Vec<PlaylistTrackBody>,
    #[serde(default)]
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistTrackBody {
    pub title: String,
    #[serde(default)]
    pub artists: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub album: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub isrc: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_seconds: Option<u32>,
}

/// `POST /api/v1/register` (capability `auth.register`, ADR-032 §6), without a token: the
/// extension makes one for this server and answers it. It accepts this once, until its
/// administrator resets it.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterRequest {
    /// A name for the server, for the extension's logs.
    pub server: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegisterAnswer {
    pub token: String,
}

const SETTINGS_TIMEOUT: Duration = Duration::from_secs(15);
const PLAYLIST_TIMEOUT: Duration = Duration::from_secs(60);

/// Asks the extension at `base` for a token of its own (capability `auth.register`).
pub async fn register(base: &str, server: &str) -> Result<String> {
    let base = base_url(base)?;
    let res = client(false)?
        .post(format!("{base}/api/v1/register"))
        .timeout(SETTINGS_TIMEOUT)
        .json(&RegisterRequest {
            server: server.to_owned(),
        })
        .send()
        .await
        .context("register")?;
    if res.status() == StatusCode::CONFLICT {
        anyhow::bail!(
            "the extension already gave a token to a server: reset it on its side, or copy its token by hand"
        );
    }
    if res.status() != StatusCode::OK {
        return Err(failure(res, "register").await);
    }
    let answer: RegisterAnswer = res.json().await.context("register: bad answer")?;
    ensure!(
        answer.token.len() >= 32
            && answer.token.len() <= 200
            && answer.token.bytes().all(|b| b.is_ascii_graphic()),
        "register: the token must be 32 to 200 visible characters"
    );
    Ok(answer.token)
}

/// How many resolve times are kept per extension.
const LATENCIES_KEPT: usize = 200;

/// A `&'static str` per distinct value: provider ids and names live as long as the server, and
/// an extension rebuilt (enabled again, reordered) gets the same one back.
pub(crate) fn intern(value: String) -> &'static str {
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
            settings: std::sync::Mutex::default(),
            given: std::sync::Mutex::default(),
        })
    }

    /// How the extension is: its health route, read with the server's token. Back after
    /// being unreachable (restarted?), or asking for its account, it is given its settings
    /// again first (ADR-032 §4), at most once a minute.
    pub async fn probe(&self) -> Probe {
        self.probe_in("").await
    }

    /// [`Self::probe`], its messages asked in `language` (`Accept-Language`).
    pub async fn probe_in(&self, language: &str) -> Probe {
        let language = language_code(language);
        let probe = self.health_probe(&language).await;
        let due = {
            let mut given = self.given.lock().unwrap_or_else(|e| e.into_inner());
            match (&probe, *given) {
                (Probe::Unreachable(_), _) => {
                    *given = None;
                    false
                }
                (_, None) => true,
                (Probe::CredentialsExpired(_), Some(at)) => at.elapsed() > Duration::from_secs(60),
                _ => false,
            }
        };
        if due && self.give_settings().await {
            return self.health_probe(&language).await;
        }
        probe
    }

    async fn health_probe(&self, language: &str) -> Probe {
        let mut req = self
            .http
            .get(format!("{}/api/v1/health", self.base))
            .bearer_auth(&self.token);
        if !language.is_empty() {
            req = req.header(reqwest::header::ACCEPT_LANGUAGE, language);
        }
        let res = req.timeout(HEALTH_TIMEOUT).send().await;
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

    /// Gives it the settings last saved, unchecked: at start-up and when it comes back
    /// (ADR-032 §4). Whether they were given.
    pub async fn give_settings(&self) -> bool {
        let values = self
            .settings
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        if !self.manifest.has(SETTINGS) || values.iter().all(|(_, v)| v.is_empty()) {
            return false;
        }
        let ok = matches!(self.send_settings(&values, false, "").await, Ok(Ok(())));
        if ok {
            *self.given.lock().unwrap_or_else(|e| e.into_inner()) = Some(std::time::Instant::now());
        } else {
            tracing::warn!(extension = self.id, "could not give it its settings");
        }
        ok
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

    /// The Settings values last saved.
    pub fn set_settings(&self, values: Vec<(String, String)>) {
        *self.settings.lock().unwrap_or_else(|e| e.into_inner()) = values;
    }

    /// Sends new Settings values, checked by the extension; `Ok(Err(…))`: those it refused.
    pub async fn configure(
        &self,
        values: &[(String, String)],
    ) -> Result<std::result::Result<(), Vec<super::wasm::FieldError>>> {
        self.configure_in(values, "").await
    }

    /// [`Self::configure`], the messages asked in `language` (`Accept-Language`).
    pub async fn configure_in(
        &self,
        values: &[(String, String)],
        language: &str,
    ) -> Result<std::result::Result<(), Vec<super::wasm::FieldError>>> {
        let out = self
            .send_settings(values, true, &language_code(language))
            .await;
        if matches!(out, Ok(Ok(()))) {
            *self.given.lock().unwrap_or_else(|e| e.into_inner()) = Some(std::time::Instant::now());
        }
        out
    }

    async fn send_settings(
        &self,
        values: &[(String, String)],
        check: bool,
        language: &str,
    ) -> Result<std::result::Result<(), Vec<super::wasm::FieldError>>> {
        ensure!(
            self.manifest.has(SETTINGS),
            "this extension has no settings"
        );
        let values: std::collections::BTreeMap<String, String> = self
            .manifest
            .settings
            .iter()
            .map(|f| {
                let v = values
                    .iter()
                    .find(|(k, _)| *k == f.key)
                    .map(|(_, v)| v.clone())
                    .filter(|v| !v.is_empty())
                    .or_else(|| f.default.clone())
                    .unwrap_or_default();
                (f.key.clone(), v)
            })
            .collect();
        let mut req = self
            .http
            .put(format!("{}/api/v1/settings", self.base))
            .bearer_auth(&self.token)
            .timeout(SETTINGS_TIMEOUT)
            .json(&SettingsRequest { values, check });
        if !language.is_empty() {
            req = req.header(reqwest::header::ACCEPT_LANGUAGE, language);
        }
        let res = req.send().await?;
        match res.status() {
            StatusCode::OK | StatusCode::NO_CONTENT => Ok(Ok(())),
            StatusCode::UNPROCESSABLE_ENTITY => {
                let body: InvalidSettings = res.json().await.context("settings: bad answer")?;
                let mut fields: Vec<super::wasm::FieldError> = body
                    .error
                    .fields
                    .into_iter()
                    .map(|f| super::wasm::FieldError {
                        key: f.key,
                        message: f.message,
                    })
                    .collect();
                if fields.is_empty() {
                    fields.push(super::wasm::FieldError {
                        key: String::new(),
                        message: body.error.message,
                    });
                }
                Ok(Err(fields))
            }
            _ => Err(failure(res, "settings").await),
        }
    }

    /// Whether it reads the playlist at `url`.
    pub fn reads_playlist(&self, url: &str) -> bool {
        self.manifest.has(PLAYLISTS_IMPORT)
            && self
                .manifest
                .playlists
                .as_ref()
                .is_some_and(|p| p.reads(url))
    }

    /// Reads the playlist at `url`.
    pub async fn read_playlist(&self, url: &str) -> Result<super::wasm::ReadPlaylist> {
        ensure!(
            self.reads_playlist(url),
            "{}: does not read {url}",
            self.manifest.name
        );
        let res = self
            .http
            .post(format!("{}/api/v1/playlists/read", self.base))
            .bearer_auth(&self.token)
            .timeout(PLAYLIST_TIMEOUT)
            .json(&PlaylistRequest {
                url: url.to_owned(),
            })
            .send()
            .await?;
        if res.status() != StatusCode::OK {
            return Err(failure(res, "playlist").await);
        }
        let p: PlaylistAnswer = res.json().await.context("playlist: bad answer")?;
        ensure!(p.tracks.len() <= 20_000, "playlist: more than 20 000 songs");
        Ok(super::wasm::ReadPlaylist {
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
        let want = end - start + 1;
        // More than asked is refused before its body is read into memory.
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
        AUTH_REGISTER, ErrorBody, ErrorDetail, FieldErrorBody, Health, MANIFEST_PATH, Manifest,
        PlaylistAnswer, PlaylistRequest, RegisterAnswer, ResolveAnswer, ResolveRequest,
        SettingsRequest,
    };
    use crate::providers::{AudioProvider, CredentialsExpired, RemoteAudio};

    /// What an extension does beyond audio (ADR-032): its Settings page, the playlists it
    /// reads. Every method has a default: implement those of the capabilities you declare.
    #[async_trait::async_trait]
    pub trait Hooks: Send + Sync {
        /// New Settings values (every field of the manifest); with `check`, make sure they
        /// work. `Err`: the values refused, the previous ones stay. `language`: of the person
        /// saving (`Accept-Language`, as [`super::language_code`]: `fr`, `en`, or empty), for
        /// the messages.
        async fn configure(
            &self,
            _values: std::collections::BTreeMap<String, String>,
            _check: bool,
            _language: &str,
        ) -> Result<(), Vec<FieldErrorBody>> {
            Ok(())
        }

        /// The playlist at `url` (one of the manifest's `playlists.urlPatterns`).
        async fn read_playlist(&self, _url: &str) -> anyhow::Result<PlaylistAnswer> {
            anyhow::bail!("this extension reads no playlists")
        }
    }

    /// Called with the token an extension gave itself on `POST /api/v1/register`, to keep it.
    pub type OnRegister = Arc<dyn Fn(&str) + Send + Sync>;

    struct Ext {
        provider: Arc<dyn AudioProvider>,
        token: Arc<std::sync::RwLock<String>>,
        manifest: Manifest,
        sessions: Mutex<HashMap<String, RemoteAudio>>,
        hooks: Option<Arc<dyn Hooks>>,
        on_register: Option<OnRegister>,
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
        router_with_hooks(provider, token, manifest, None, None)
    }

    /// The same, with Settings and playlists (`hooks`) and, for the capability
    /// `auth.register`, the token given to the first server that asks while `token` is empty
    /// (`on_register` keeps it: a file of the extension's own).
    pub fn router_with_hooks(
        provider: Arc<dyn AudioProvider>,
        token: Arc<std::sync::RwLock<String>>,
        manifest: Manifest,
        hooks: Option<Arc<dyn Hooks>>,
        on_register: Option<OnRegister>,
    ) -> Router {
        let ext = Arc::new(Ext {
            provider,
            token,
            manifest,
            sessions: Mutex::default(),
            hooks,
            on_register,
        });
        Router::new()
            .route(MANIFEST_PATH, get(manifest_of))
            .route("/api/v1/health", get(health))
            .route("/api/v1/audio/resolve", post(resolve))
            .route(
                "/api/v1/audio/sessions/{id}",
                get(read).head(read).delete(free),
            )
            .route("/api/v1/settings", axum::routing::put(settings))
            .route("/api/v1/playlists/read", post(playlist))
            .route("/api/v1/register", post(register))
            .with_state(ext)
    }

    async fn settings(
        State(ext): State<Arc<Ext>>,
        headers: HeaderMap,
        body: Result<Json<SettingsRequest>, JsonRejection>,
    ) -> Response {
        if let Err(r) = authorized(&ext, &headers) {
            return *r;
        }
        let Ok(Json(req)) = body else {
            return error(StatusCode::BAD_REQUEST, "bad_request", "settings expected");
        };
        let Some(hooks) = &ext.hooks else {
            return error(StatusCode::NOT_FOUND, "not_found", "no settings");
        };
        let language = headers
            .get(axum::http::header::ACCEPT_LANGUAGE)
            .and_then(|v| v.to_str().ok())
            .map(super::language_code)
            .unwrap_or_default();
        match hooks.configure(req.values, req.check, &language).await {
            Ok(()) => StatusCode::NO_CONTENT.into_response(),
            Err(fields) => (
                StatusCode::UNPROCESSABLE_ENTITY,
                Json(serde_json::json!({
                    "error": {"code": "invalid_settings", "message": "settings refused", "fields": fields}
                })),
            )
                .into_response(),
        }
    }

    async fn playlist(
        State(ext): State<Arc<Ext>>,
        headers: HeaderMap,
        body: Result<Json<PlaylistRequest>, JsonRejection>,
    ) -> Response {
        if let Err(r) = authorized(&ext, &headers) {
            return *r;
        }
        let Ok(Json(req)) = body else {
            return error(StatusCode::BAD_REQUEST, "bad_request", "{\"url\"} expected");
        };
        let Some(hooks) = &ext.hooks else {
            return error(StatusCode::NOT_FOUND, "not_found", "no playlists");
        };
        match hooks.read_playlist(&req.url).await {
            Ok(p) => Json(p).into_response(),
            Err(e) if e.is::<CredentialsExpired>() => error(
                StatusCode::SERVICE_UNAVAILABLE,
                "credentials_expired",
                format!("{e:#}"),
            ),
            Err(e) => error(StatusCode::BAD_GATEWAY, "unavailable", format!("{e:#}")),
        }
    }

    async fn register(State(ext): State<Arc<Ext>>, body: axum::body::Bytes) -> Response {
        let _ = body;
        if !ext.manifest.has(AUTH_REGISTER) {
            return error(StatusCode::NOT_FOUND, "not_found", "no auth.register");
        }
        let mut token = ext.token.write().unwrap_or_else(|e| e.into_inner());
        if !token.is_empty() {
            // Given once: a second server (or anyone else) gets nothing.
            return error(
                StatusCode::CONFLICT,
                "already_registered",
                "a server already has a token",
            );
        }
        let fresh = super::new_token();
        token.clone_from(&fresh);
        drop(token);
        if let Some(keep) = &ext.on_register {
            keep(&fresh);
        }
        Json(RegisterAnswer { token: fresh }).into_response()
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
            // An empty token (not given yet) never matches; compared in constant time.
            .is_some_and(|t| {
                ext.token.read().is_ok_and(|token| {
                    !token.is_empty()
                        && t.len() == token.len()
                        && t.bytes()
                            .zip(token.bytes())
                            .fold(0u8, |d, (a, b)| d | (a ^ b))
                            == 0
                })
            });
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
            permissions: None,
            settings: Vec::new(),
            playlists: None,
            translations: Default::default(),
        }
    }

    #[test]
    fn languages_and_translations() {
        assert_eq!(super::language_code("fr-FR,fr;q=0.9,en;q=0.8"), "fr");
        assert_eq!(super::language_code("EN_us"), "en");
        assert_eq!(super::language_code(""), "");
        assert_eq!(super::language_code("*"), "");
        assert_eq!(super::language_code("1x"), "");
        let mut m = manifest();
        m.license = Some("Private".into());
        m.translations.insert(
            "fr".into(),
            super::Translation {
                name: Some("Exemple".into()),
                description: None,
                license: Some("Privée".into()),
            },
        );
        m.validate().unwrap();
        assert_eq!(m.name_in("fr-CA"), "Exemple");
        assert_eq!(m.license_in("fr").as_deref(), Some("Privée"));
        assert_eq!(m.name_in("de"), m.name);
        assert_eq!(m.description_in("fr"), m.description);
        m.translations
            .insert("FR".into(), super::Translation::default());
        assert!(m.validate().is_err(), "a language code is lowercase");
    }

    #[test]
    fn settings_and_playlists_are_checked() {
        let mut m: Manifest = serde_json::from_value(serde_json::json!({
            "manifestVersion": 1, "id": "dev.musonic.test", "name": "T", "version": "1",
            "protocol": {"min": 1, "max": 1},
            "capabilities": ["playlists.import", "settings"],
            "settings": [
                {"key": "arl", "label": {"fr": "ARL", "en": "ARL"}, "type": "secret", "required": true},
                {"key": "quality", "label": "Quality", "type": "select", "default": "320",
                 "options": [{"value": "128", "label": "128"}, {"value": "320", "label": "320"}]}
            ],
            "playlists": {"urlPatterns": ["https://open.example.org/playlist/*"]}
        }))
        .unwrap();
        m.validate().unwrap();
        let p = m.playlists.clone().unwrap();
        assert!(p.reads("https://open.example.org/playlist/37i9dQ?si=x"));
        assert!(!p.reads("https://open.example.org/album/1"));
        assert!(!p.reads("https://evil.net/https://open.example.org/playlist/1"));
        assert!(m.settings[0].accepts("").is_err());
        assert!(m.settings[1].accepts("999").is_err());
        assert!(m.settings[1].accepts("128").is_ok());
        m.capabilities = vec!["playlists.import".into()];
        assert!(m.validate().is_err(), "settings without the capability");
        m.capabilities = vec!["settings".into()];
        assert!(m.validate().is_err(), "neither audio nor playlists");
        m.capabilities = vec!["playlists.import".into(), "settings".into()];
        m.playlists = Some(super::PlaylistsManifest {
            url_patterns: vec!["https://*.example.org/x".into()],
        });
        assert!(m.validate().is_err(), "wildcard domain");
    }

    #[test]
    fn globs() {
        assert!(super::glob("https://a.org/p/*", "https://a.org/p/1"));
        assert!(super::glob("https://a.org/*/x", "https://a.org/q/r/x"));
        assert!(!super::glob("https://a.org/p/*", "https://a.org/q/1"));
        assert!(super::glob("https://a.org/p", "https://a.org/p"));
        assert!(!super::glob("https://a.org/p", "https://a.org/p2"));
        assert!(!super::glob("https://a.org/*", "https://a.org/a b"));
    }

    #[test]
    fn permissions_are_domain_names() {
        let mut m = manifest();
        m.permissions = Some(super::Permissions {
            network: vec!["api.example.org".into(), "*.cdn.example.org".into()],
        });
        m.validate().unwrap();
        let p = m.permissions.clone().unwrap();
        assert!(p.allows("api.example.org"));
        assert!(p.allows("API.example.org."));
        assert!(p.allows("e1.cdn.example.org"));
        assert!(!p.allows("cdn.example.org"));
        assert!(!p.allows("example.org"));
        assert!(!p.allows("api.example.org.evil.net"));
        for bad in [
            "127.0.0.1",
            "localhost",
            "*.org",
            "a..b",
            "Ex.org",
            "-a.org",
            "http://a.org",
        ] {
            m.permissions = Some(super::Permissions {
                network: vec![bad.into()],
            });
            assert!(m.validate().is_err(), "{bad} accepted");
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

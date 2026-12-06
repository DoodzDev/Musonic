//! The extensions added from the console, kept in the `extension` table and placed in the
//! [`ProviderChain`] in their order. Changed while the server runs: every change reloads the
//! chain, without a restart.
//!
//! Two kinds, one list (ADR-030, ADR-032):
//! - `http`: a program of its own the server calls by address ([`HttpExtension`]);
//! - `wasm`: a `.musonic` file run by the server itself ([`WasmExtension`]), its package kept in
//!   `<data>/extensions/<id>.musonic` and the version before beside it.

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{Arc, OnceLock},
    time::Duration,
};

use anyhow::{Context, Result, bail};
use async_trait::async_trait;
use rusqlite::{OptionalExtension, params};
use tokio::sync::RwLock;

use crate::{
    db::Db,
    playlist_import::{MAX_TRACKS, PlaylistSource, SourceError, SourcePlaylist, SourceTrack},
    providers::{
        AudioProvider, CredentialsExpired, ProviderChain, TrackQuery,
        extension::{HttpExtension, Manifest, Probe},
        wasm::{self, ReadPlaylist, WasmExtension, WasmRuntime},
    },
    users::Users,
};

/// How an extension runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Http,
    Wasm,
}

impl Kind {
    pub fn as_str(self) -> &'static str {
        match self {
            Kind::Http => "http",
            Kind::Wasm => "wasm",
        }
    }
}

/// A row of the `extension` table.
#[derive(Debug, Clone)]
pub struct Installed {
    pub id: String,
    /// The address of an `http` extension; where a `wasm` one came from (`file` when dropped).
    pub url: String,
    /// Sealed with the server's key (empty for `wasm`).
    pub token: String,
    pub enabled: bool,
    pub position: i64,
    pub manifest: Manifest,
    pub added_at: i64,
    pub kind: Kind,
    /// The Settings values, a sealed JSON object (empty: none saved).
    pub settings: String,
}

/// An extension running now.
#[derive(Clone)]
pub enum Live {
    Http(Arc<HttpExtension>),
    Wasm(WasmExtension),
}

impl Live {
    pub fn manifest(&self) -> &Manifest {
        match self {
            Live::Http(e) => e.manifest(),
            Live::Wasm(e) => e.manifest(),
        }
    }

    /// How it is, its messages in `language` when it can.
    pub async fn probe(&self, language: &str) -> Probe {
        match self {
            Live::Http(e) => e.probe_in(language).await,
            Live::Wasm(e) => e.status(language).await,
        }
    }

    pub fn latency(&self) -> (Option<Duration>, Option<Duration>, usize) {
        match self {
            Live::Http(e) => e.latency(),
            Live::Wasm(e) => e.latency(),
        }
    }

    fn audio(&self) -> Option<Arc<dyn AudioProvider>> {
        match self {
            Live::Http(e) if e.manifest().has(crate::providers::extension::AUDIO_RESOLVE) => {
                Some(e.clone())
            }
            Live::Wasm(e) if e.serves_audio() => Some(Arc::new(e.clone())),
            _ => None,
        }
    }

    pub fn reads_playlist(&self, url: &str) -> bool {
        match self {
            Live::Http(e) => e.reads_playlist(url),
            Live::Wasm(e) => e.reads_playlist(url),
        }
    }

    pub async fn read_playlist(&self, url: &str) -> Result<ReadPlaylist> {
        match self {
            Live::Http(e) => e.read_playlist(url).await,
            Live::Wasm(e) => e.read_playlist(url).await,
        }
    }

    /// New settings, checked by the extension; `Ok(Err(…))`: the values it refused.
    pub async fn configure(
        &self,
        values: Vec<(String, String)>,
        language: &str,
    ) -> Result<std::result::Result<(), Vec<wasm::FieldError>>> {
        match self {
            Live::Http(e) => e.configure_in(&values, language).await,
            Live::Wasm(e) => e.configure(values, language).await,
        }
    }
}

/// The extensions running now, by manifest id.
pub struct ExtensionRegistry {
    live: RwLock<HashMap<String, Live>>,
    data_dir: PathBuf,
    /// Made when the first `.musonic` extension is loaded: nothing is spent without one.
    runtime: OnceLock<Arc<WasmRuntime>>,
}

impl Default for ExtensionRegistry {
    fn default() -> Self {
        Self::new(std::env::temp_dir().join("musonic-extensions"))
    }
}

impl ExtensionRegistry {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            live: RwLock::default(),
            data_dir,
            runtime: OnceLock::new(),
        }
    }

    /// The engine running `.musonic` extensions.
    pub fn runtime(&self) -> Result<Arc<WasmRuntime>> {
        if let Some(r) = self.runtime.get() {
            return Ok(r.clone());
        }
        let r = WasmRuntime::new(self.data_dir.join("extensions").join("compiled"))?;
        Ok(self.runtime.get_or_init(|| r).clone())
    }

    /// Where the package of the `.musonic` extension `id` is kept.
    pub fn package_path(&self, id: &str) -> PathBuf {
        wasm::package_path(&self.data_dir, id)
    }

    /// The version kept before the current one.
    pub fn previous_path(&self, id: &str) -> PathBuf {
        previous_path(&self.data_dir, id)
    }

    /// A `.musonic` extension loaded from its package (not placed anywhere).
    pub fn load_package(&self, package: &wasm::Package) -> Result<WasmExtension> {
        self.runtime()?.load(package)
    }

    fn build(&self, row: &Installed, users: &Users) -> Result<Live> {
        let values = settings_of(users, &row.settings)?;
        match row.kind {
            Kind::Http => {
                let token = users.unseal(&row.token)?;
                let ext = HttpExtension::from_manifest(&row.url, &token, row.manifest.clone())?;
                ext.set_settings(values);
                let ext = Arc::new(ext);
                // Given its settings again at start-up (ADR-032 §4), without waiting for it.
                if let Ok(rt) = tokio::runtime::Handle::try_current() {
                    let e = ext.clone();
                    rt.spawn(async move { e.give_settings().await });
                }
                Ok(Live::Http(ext))
            }
            Kind::Wasm => {
                let path = self.package_path(&row.id);
                let bytes =
                    std::fs::read(&path).with_context(|| format!("reading {}", path.display()))?;
                let package = wasm::read_package(&bytes)?;
                if package.manifest.id != row.id {
                    bail!(
                        "{} holds another extension ({})",
                        path.display(),
                        package.manifest.id
                    );
                }
                let ext = self.load_package(&package)?;
                ext.set_settings(values);
                // Only the code of this version and of the one before stays on disk.
                let previous = std::fs::read(self.previous_path(&row.id))
                    .ok()
                    .and_then(|b| wasm::read_package(&b).ok());
                let mut keep = vec![&package];
                keep.extend(previous.as_ref());
                self.runtime()?.prune(&row.id, &keep);
                Ok(Live::Wasm(ext))
            }
        }
    }

    /// Builds the enabled extensions from the table and puts them in `chain`, in order.
    pub async fn reload(&self, db: &Db, users: &Users, chain: &ProviderChain) -> Result<()> {
        let rows = list(db).await?;
        let mut live = HashMap::new();
        let mut ordered: Vec<Arc<dyn AudioProvider>> = Vec::new();
        for row in rows.into_iter().filter(|r| r.enabled) {
            match self.build(&row, users) {
                Ok(ext) => {
                    if let Some(audio) = ext.audio() {
                        ordered.push(audio);
                    }
                    live.insert(row.id, ext);
                }
                Err(e) => tracing::warn!(extension = %row.id, "not loaded: {e:#}"),
            }
        }
        tracing::info!(
            extensions = ?ordered.iter().map(|e| e.id()).collect::<Vec<_>>(),
            "audio extensions"
        );
        chain.set_extensions(ordered);
        *self.live.write().await = live;
        Ok(())
    }

    /// The running extension `id`, if it is enabled.
    pub async fn get(&self, id: &str) -> Option<Live> {
        self.live.read().await.get(id).cloned()
    }

    /// The first running extension (in their order) that reads the playlist at `url`.
    pub async fn playlist_source(&self, db: &Db, url: &str) -> Option<Arc<dyn PlaylistSource>> {
        let order = list(db).await.ok()?;
        let live = self.live.read().await;
        order.iter().find_map(|row| {
            let ext = live.get(&row.id)?;
            ext.reads_playlist(url).then(|| {
                Arc::new(ExtensionPlaylists {
                    id: crate::providers::extension::intern(
                        crate::providers::extension::provider_id(&row.id),
                    ),
                    ext: ext.clone(),
                }) as Arc<dyn PlaylistSource>
            })
        })
    }

    /// The running extension whose playlists source id is `source` (for a job read again).
    pub async fn playlist_source_by_id(&self, source: &str) -> Option<Arc<dyn PlaylistSource>> {
        let live = self.live.read().await;
        live.iter().find_map(|(id, ext)| {
            (crate::providers::extension::provider_id(id) == source
                && ext.manifest().playlists.is_some())
            .then(|| {
                Arc::new(ExtensionPlaylists {
                    id: crate::providers::extension::intern(source.to_owned()),
                    ext: ext.clone(),
                }) as Arc<dyn PlaylistSource>
            })
        })
    }
}

fn previous_path(data_dir: &Path, id: &str) -> PathBuf {
    data_dir
        .join("extensions")
        .join(format!("{id}.previous.musonic"))
}

/// The saved Settings values, from their sealed form.
pub fn settings_of(users: &Users, sealed: &str) -> Result<Vec<(String, String)>> {
    if sealed.is_empty() {
        return Ok(Vec::new());
    }
    let json = users.unseal(sealed).context("settings")?;
    let map: std::collections::BTreeMap<String, String> =
        serde_json::from_str(&json).context("settings")?;
    Ok(map.into_iter().collect())
}

/// The sealed form of Settings values.
pub fn seal_settings(users: &Users, values: &[(String, String)]) -> Result<String> {
    let map: std::collections::BTreeMap<&str, &str> = values
        .iter()
        .filter(|(_, v)| !v.is_empty())
        .map(|(k, v)| (k.as_str(), v.as_str()))
        .collect();
    users.seal(&serde_json::to_string(&map)?)
}

/// An extension reading playlists, as an import source.
struct ExtensionPlaylists {
    id: &'static str,
    ext: Live,
}

#[async_trait]
impl PlaylistSource for ExtensionPlaylists {
    fn id(&self) -> &'static str {
        self.id
    }

    fn knows(&self, url: &str) -> bool {
        self.ext.reads_playlist(url)
    }

    async fn playlist(&self, url: &str) -> Result<SourcePlaylist, SourceError> {
        let p = self.ext.read_playlist(url).await.map_err(|e| {
            if e.is::<CredentialsExpired>() {
                SourceError::Unsupported(format!(
                    "{}: its account no longer works, see its Settings in the console",
                    self.ext.manifest().name
                ))
            } else {
                SourceError::Unavailable(e)
            }
        })?;
        let total = p.tracks.len();
        Ok(SourcePlaylist {
            source: self.id.to_owned(),
            id: Some(url.trim().to_owned()),
            name: p.name,
            owner: None,
            cover_url: None,
            total: Some(u32::try_from(total).unwrap_or(u32::MAX)),
            tracks: p
                .tracks
                .into_iter()
                .take(MAX_TRACKS)
                .map(|t: TrackQuery| SourceTrack {
                    title: t.title,
                    artists: t.artists,
                    album: t.album,
                    duration_ms: (t.duration > 0).then_some(t.duration * 1000),
                    isrc: t.isrc,
                    link: None,
                    id: None,
                })
                .collect(),
            app_link: None,
        })
    }
}

fn row(r: &rusqlite::Row) -> rusqlite::Result<(Installed, String)> {
    let manifest: String = r.get(5)?;
    let kind: String = r.get(7)?;
    Ok((
        Installed {
            id: r.get(0)?,
            url: r.get(1)?,
            token: r.get(2)?,
            enabled: r.get(3)?,
            position: r.get(4)?,
            manifest: Manifest::audio("x.x", "x", "x"),
            added_at: r.get(6)?,
            kind: if kind == "wasm" {
                Kind::Wasm
            } else {
                Kind::Http
            },
            settings: r.get(8)?,
        },
        manifest,
    ))
}

const COLUMNS: &str = "id, url, token, enabled, position, manifest, added_at, kind, settings";

fn parse((mut installed, manifest): (Installed, String)) -> Option<Installed> {
    match serde_json::from_str(&manifest) {
        Ok(m) => {
            installed.manifest = m;
            Some(installed)
        }
        Err(e) => {
            tracing::warn!(extension = %installed.id, "stored manifest unreadable: {e}");
            None
        }
    }
}

/// Every extension, in order.
pub async fn list(db: &Db) -> Result<Vec<Installed>> {
    db.call(|c| {
        let rows = c
            .prepare(&format!(
                "SELECT {COLUMNS} FROM extension ORDER BY position, added_at"
            ))?
            .query_map([], row)?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(rows.into_iter().filter_map(parse).collect())
    })
    .await
}

pub async fn get(db: &Db, id: &str) -> Result<Option<Installed>> {
    let id = id.to_owned();
    db.call(move |c| {
        Ok(c.query_row(
            &format!("SELECT {COLUMNS} FROM extension WHERE id = ?1"),
            [&id],
            row,
        )
        .optional()?
        .and_then(parse))
    })
    .await
}

/// Adds an extension, last in the order. Fails if one with the same id is there.
pub async fn add(db: &Db, url: &str, sealed_token: &str, manifest: &Manifest) -> Result<()> {
    add_kind(db, Kind::Http, url, sealed_token, manifest).await
}

/// Adds an extension of `kind`, last in the order. Fails if one with the same id is there.
pub async fn add_kind(
    db: &Db,
    kind: Kind,
    url: &str,
    sealed_token: &str,
    manifest: &Manifest,
) -> Result<()> {
    let (id, url, token) = (manifest.id.clone(), url.to_owned(), sealed_token.to_owned());
    let json = serde_json::to_string(manifest)?;
    let added = db
        .call(move |c| {
            Ok(c.execute(
                "INSERT INTO extension(id, url, token, position, manifest, kind)
                 SELECT ?1, ?2, ?3, coalesce(max(position), 0) + 1, ?4, ?5 FROM extension
                 WHERE NOT EXISTS (SELECT 1 FROM extension WHERE id = ?1)",
                params![id, url, token, json, kind.as_str()],
            )?)
        })
        .await?;
    if added == 0 {
        bail!("already added");
    }
    Ok(())
}

/// Changes `enabled`, the token or the manifest of `id`; returns whether it exists.
pub async fn update(
    db: &Db,
    id: &str,
    enabled: Option<bool>,
    sealed_token: Option<String>,
    manifest: Option<&Manifest>,
) -> Result<bool> {
    let id = id.to_owned();
    let manifest = manifest.map(serde_json::to_string).transpose()?;
    db.call(move |c| {
        Ok(c.execute(
            "UPDATE extension SET enabled = coalesce(?2, enabled), token = coalesce(?3, token),
                 manifest = coalesce(?4, manifest), updated_at = unixepoch()
             WHERE id = ?1",
            params![id, enabled, sealed_token, manifest],
        )? > 0)
    })
    .await
}

/// A `.musonic` extension replaced by another version: its manifest and where it came from.
pub async fn update_package(db: &Db, id: &str, url: &str, manifest: &Manifest) -> Result<bool> {
    let (id, url) = (id.to_owned(), url.to_owned());
    let manifest = serde_json::to_string(manifest)?;
    db.call(move |c| {
        Ok(c.execute(
            "UPDATE extension SET url = ?2, manifest = ?3, updated_at = unixepoch()
             WHERE id = ?1 AND kind = 'wasm'",
            params![id, url, manifest],
        )? > 0)
    })
    .await
}

/// Saves the sealed Settings values of `id`.
pub async fn set_settings(db: &Db, id: &str, sealed: &str) -> Result<bool> {
    let (id, sealed) = (id.to_owned(), sealed.to_owned());
    db.call(move |c| {
        Ok(c.execute(
            "UPDATE extension SET settings = ?2, updated_at = unixepoch() WHERE id = ?1",
            params![id, sealed],
        )? > 0)
    })
    .await
}

/// Puts the extensions in the order of `ids`; the others follow, in their current order.
pub async fn reorder(db: &Db, ids: Vec<String>) -> Result<()> {
    db.call(move |c| {
        let tx = c.transaction()?;
        let current: Vec<String> = tx
            .prepare("SELECT id FROM extension ORDER BY position, added_at")?
            .query_map([], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        let mut order: Vec<&String> = ids.iter().filter(|id| current.contains(id)).collect();
        order.extend(current.iter().filter(|id| !ids.contains(id)));
        for (i, id) in order.iter().enumerate() {
            tx.execute(
                "UPDATE extension SET position = ?2, updated_at = unixepoch() WHERE id = ?1",
                params![id, i as i64 + 1],
            )?;
        }
        tx.commit()?;
        Ok(())
    })
    .await
}

pub async fn remove(db: &Db, id: &str) -> Result<bool> {
    let id = id.to_owned();
    db.call(move |c| Ok(c.execute("DELETE FROM extension WHERE id = ?1", [&id])? > 0))
        .await
}

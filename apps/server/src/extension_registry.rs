//! The audio extensions added from the console (ADR-030): kept in the `extension` table, built
//! into [`HttpExtension`]s and placed in the [`ProviderChain`] in their order. Changed while
//! the server runs: every change reloads the chain, without a restart.

use std::{collections::HashMap, sync::Arc};

use anyhow::{Result, bail};
use rusqlite::{OptionalExtension, params};
use tokio::sync::RwLock;

use crate::{
    db::Db,
    providers::{
        AudioProvider, ProviderChain,
        extension::{HttpExtension, Manifest},
    },
    users::Users,
};

/// A row of the `extension` table.
#[derive(Debug, Clone)]
pub struct Installed {
    pub id: String,
    pub url: String,
    /// Sealed with the server's key.
    pub token: String,
    pub enabled: bool,
    pub position: i64,
    pub manifest: Manifest,
    pub added_at: i64,
}

/// The extensions running now, by manifest id.
#[derive(Default)]
pub struct ExtensionRegistry {
    live: RwLock<HashMap<String, Arc<HttpExtension>>>,
}

impl ExtensionRegistry {
    /// Builds the enabled extensions from the table and puts them in `chain`, in order.
    pub async fn reload(&self, db: &Db, users: &Users, chain: &ProviderChain) -> Result<()> {
        let rows = list(db).await?;
        let mut live = HashMap::new();
        let mut ordered: Vec<Arc<dyn AudioProvider>> = Vec::new();
        for row in rows.into_iter().filter(|r| r.enabled) {
            let built = users.unseal(&row.token).and_then(|token| {
                HttpExtension::from_manifest(&row.url, &token, row.manifest.clone())
            });
            match built {
                Ok(ext) => {
                    let ext = Arc::new(ext);
                    ordered.push(ext.clone());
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
    pub async fn get(&self, id: &str) -> Option<Arc<HttpExtension>> {
        self.live.read().await.get(id).cloned()
    }
}

fn row(r: &rusqlite::Row) -> rusqlite::Result<(Installed, String)> {
    let manifest: String = r.get(5)?;
    Ok((
        Installed {
            id: r.get(0)?,
            url: r.get(1)?,
            token: r.get(2)?,
            enabled: r.get(3)?,
            position: r.get(4)?,
            manifest: Manifest::audio("x.x", "x", "x"),
            added_at: r.get(6)?,
        },
        manifest,
    ))
}

const COLUMNS: &str = "id, url, token, enabled, position, manifest, added_at";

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
    let (id, url, token) = (manifest.id.clone(), url.to_owned(), sealed_token.to_owned());
    let json = serde_json::to_string(manifest)?;
    let added = db
        .call(move |c| {
            Ok(c.execute(
                "INSERT INTO extension(id, url, token, position, manifest)
                 SELECT ?1, ?2, ?3, coalesce(max(position), 0) + 1, ?4 FROM extension
                 WHERE NOT EXISTS (SELECT 1 FROM extension WHERE id = ?1)",
                params![id, url, token, json],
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

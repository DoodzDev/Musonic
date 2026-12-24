//! Playlists: reading, creating, editing, deleting.
//!
//! A playlist may be shared with other accounts of the server (ADR-034): its members add, remove
//! and move songs; the rest stays the owner's.

use std::collections::HashMap;

use serde_json::{Value, json};

use rusqlite::{Connection, OptionalExtension, Transaction, params};

use super::{ApiError, Code, Ctx, Reply, model, one, online};
use crate::{
    events::{Event, PlaylistAction},
    library::import,
};

const PLAYLIST_SELECT: &str = "
SELECT p.id, p.name, p.comment, p.public, p.created_at, p.updated_at, u.username,
       count(t.id) FILTER (WHERE f.visible), coalesce(sum(t.duration_ms) FILTER (WHERE f.visible), 0),
       p.cover_path,
       (SELECT t2.album_id FROM playlist_track pt2 JOIN track t2 ON t2.id = pt2.track_id
         WHERE pt2.playlist_id = p.id ORDER BY pt2.position LIMIT 1),
       p.owner_id,
       (SELECT group_concat(m.user_id, ' ') FROM playlist_member m WHERE m.playlist_id = p.id)
  FROM playlist p
  JOIN user u ON u.id = p.owner_id
  LEFT JOIN playlist_track pt ON pt.playlist_id = p.id
  LEFT JOIN track t ON t.id = pt.track_id
  LEFT JOIN (SELECT track_id, 1 AS visible FROM track_file WHERE missing = 0
             UNION SELECT track_id, 1 FROM track_source) f
         ON f.track_id = t.id";

/// Playlists `?1` may see: theirs, those shared with them, the public ones.
const VISIBLE: &str = "(p.owner_id = ?1 OR p.public = 1
    OR EXISTS (SELECT 1 FROM playlist_member m WHERE m.playlist_id = p.id AND m.user_id = ?1))";

/// `readonly` is OpenSubsonic's; `musonicMembers` (how many) and `musonicMember` (`user` is one)
/// are only on a shared playlist.
fn playlist(r: &rusqlite::Row, user: &str) -> rusqlite::Result<Value> {
    let id: String = r.get(0)?;
    let first_album: Option<String> = r.get(10)?;
    let owner: String = r.get(11)?;
    let members: Option<String> = r.get(12)?;
    let members: Vec<&str> = members
        .as_deref()
        .map(|m| m.split(' ').collect())
        .unwrap_or_default();
    let member = members.contains(&user);
    let mut pl = json!({
        "id": id,
        "name": r.get::<_, String>(1)?,
        "comment": r.get::<_, String>(2)?,
        "public": r.get::<_, i64>(3)? != 0,
        "created": model::iso(r.get(4)?),
        "changed": model::iso(r.get(5)?),
        "owner": r.get::<_, String>(6)?,
        "songCount": r.get::<_, i64>(7)?,
        "duration": (r.get::<_, i64>(8)? + 500) / 1000,
        "coverArt": if r.get::<_, Option<String>>(9)?.is_some() { Some(format!("pl-{id}")) } else { first_album },
        "readonly": owner != user && !member,
    });
    if !members.is_empty() {
        pl["musonicMembers"] = json!(members.len());
        pl["musonicMember"] = json!(member);
    }
    Ok(pl)
}

pub async fn get_playlists(ctx: &Ctx) -> Reply {
    let user = ctx.user.id.clone();
    let rows = ctx
        .state
        .db
        .call(move |c| {
            let mut st = c.prepare_cached(&format!(
                "{PLAYLIST_SELECT} WHERE {VISIBLE} GROUP BY p.id ORDER BY p.name COLLATE NOCASE"
            ))?;
            Ok(st
                .query_map([&user], |r| playlist(r, &user))?
                .collect::<rusqlite::Result<Vec<_>>>()?)
        })
        .await?;
    Ok(one("playlists", json!({ "playlist": rows })))
}

/// A playlist with its songs, when `user` may see it.
fn load(c: &Connection, id: &str, user: &str) -> rusqlite::Result<Option<Value>> {
    let mut st = c.prepare_cached(&format!(
        "{PLAYLIST_SELECT} WHERE p.id = ?2 AND {VISIBLE} GROUP BY p.id"
    ))?;
    let Some(mut pl) = st
        .query_map([user, id], |r| playlist(r, user))?
        .next()
        .transpose()?
    else {
        return Ok(None);
    };
    // In playlist order, a track listed twice shown twice; a track that cannot be played (no
    // file present, no online source) is left out.
    let order: Vec<(String, Option<String>)> = c
        .prepare_cached(
            "SELECT pt.track_id, u.username FROM playlist_track pt
               JOIN playlist p ON p.id = pt.playlist_id
               LEFT JOIN user u ON u.id = coalesce(pt.added_by, p.owner_id)
              WHERE pt.playlist_id = ?1 ORDER BY pt.position",
        )?
        .query_map([id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    let songs: HashMap<String, Value> = model::songs(
        c,
        &format!(
            "t.id IN (SELECT track_id FROM playlist_track WHERE playlist_id = ?2) AND {}",
            model::PLAYABLE
        ),
        "t.id",
        &[&user, &id],
    )?
    .into_iter()
    .map(|s| (s["id"].as_str().unwrap_or_default().to_owned(), s))
    .collect();
    let shared = pl.get("musonicMembers").is_some();
    pl["entry"] = json!(
        order
            .iter()
            .filter_map(|(t, by)| {
                let mut song = songs.get(t)?.clone();
                if let (true, Some(by)) = (shared, by) {
                    song["musonicAddedBy"] = json!(by);
                }
                Some(song)
            })
            .collect::<Vec<_>>()
    );
    Ok(Some(pl))
}

pub async fn get_playlist(ctx: &Ctx) -> Reply {
    let id = ctx.params.require("id")?.to_owned();
    let user = ctx.user.id.clone();
    let found = ctx.state.db.call(move |c| Ok(load(c, &id, &user)?)).await?;
    found
        .map(|p| one("playlist", p))
        .ok_or_else(|| ApiError::not_found("Playlist"))
}

// Editing ---------------------------------------------------------------------------------
//
// Clients only see the playable tracks (see `load`), so the positions they send count those
// alone. Hidden tracks (file gone, no online source) are kept where they were.

#[derive(Debug, Clone, PartialEq)]
struct Entry {
    track_id: String,
    added_at: i64,
    /// None: the owner.
    added_by: Option<String>,
    visible: bool,
}

fn entries(tx: &Transaction, playlist: &str) -> rusqlite::Result<Vec<Entry>> {
    tx.prepare_cached(&format!(
        "SELECT pt.track_id, pt.added_at, pt.added_by, {}
           FROM playlist_track pt WHERE pt.playlist_id = ?1 ORDER BY pt.position",
        model::playable("pt.track_id")
    ))?
    .query_map([playlist], |r| {
        Ok(Entry {
            track_id: r.get(0)?,
            added_at: r.get(1)?,
            added_by: r.get(2)?,
            visible: r.get(3)?,
        })
    })?
    .collect()
}

fn save_entries(tx: &Transaction, playlist: &str, entries: &[Entry]) -> rusqlite::Result<()> {
    tx.prepare_cached("DELETE FROM playlist_track WHERE playlist_id = ?1")?
        .execute([playlist])?;
    let mut ins = tx.prepare_cached(
        "INSERT INTO playlist_track(playlist_id, position, track_id, added_at, added_by)
         VALUES (?1, ?2, ?3, ?4, ?5)",
    )?;
    for (pos, e) in entries.iter().enumerate() {
        ins.execute(params![
            playlist, pos as i64, e.track_id, e.added_at, e.added_by
        ])?;
    }
    tx.prepare_cached("UPDATE playlist SET updated_at = unixepoch() WHERE id = ?1")?
        .execute([playlist])?;
    Ok(())
}

/// The visible list becomes `new` (track ids, with their visibility); each hidden entry stays
/// right after the visible track it followed, or goes to the end when that track is gone.
fn replace_visible(old: &[Entry], new: Vec<(String, bool)>, at: i64, by: &str) -> Vec<Entry> {
    // Hidden entries, by the visible track before them (None = at the start).
    let mut hidden: Vec<(Option<String>, Entry)> = Vec::new();
    let mut before: Option<String> = None;
    for e in old {
        if e.visible {
            before = Some(e.track_id.clone());
        } else {
            hidden.push((before.clone(), e.clone()));
        }
    }
    let take = |hidden: &mut Vec<(Option<String>, Entry)>, anchor: Option<&str>| {
        let (now, rest): (Vec<_>, Vec<_>) = std::mem::take(hidden)
            .into_iter()
            .partition(|(a, _)| a.as_deref() == anchor);
        *hidden = rest;
        now.into_iter().map(|(_, e)| e)
    };
    let mut out: Vec<Entry> = take(&mut hidden, None).collect();
    let mut placed = std::collections::HashSet::new();
    for (track_id, visible) in new {
        let (added_at, added_by) = old
            .iter()
            .find(|e| e.track_id == track_id)
            .map_or((at, Some(by.to_owned())), |e| {
                (e.added_at, e.added_by.clone())
            });
        let first = placed.insert(track_id.clone());
        out.push(Entry {
            track_id: track_id.clone(),
            added_at,
            added_by,
            visible,
        });
        if first {
            out.extend(take(&mut hidden, Some(&track_id)));
        }
    }
    out.extend(hidden.into_iter().map(|(_, e)| e));
    out
}

/// Removes the visible entries at `indexes` (positions among visible entries; unknown ones
/// are ignored).
fn remove_visible(entries: Vec<Entry>, indexes: &[usize]) -> Vec<Entry> {
    let mut visible = 0;
    entries
        .into_iter()
        .filter(|e| {
            if !e.visible {
                return true;
            }
            let keep = !indexes.contains(&visible);
            visible += 1;
            keep
        })
        .collect()
}

/// Track ids with whether a file is present; `Err` names the first unknown one.
fn songs_to_add(
    tx: &Transaction,
    ids: &[String],
) -> rusqlite::Result<Result<Vec<(String, bool)>, String>> {
    let mut st = tx.prepare_cached(&format!(
        "SELECT {} FROM track t WHERE t.id = ?1",
        model::playable("t.id")
    ))?;
    let mut out = Vec::with_capacity(ids.len());
    for id in ids {
        match st.query_row([id], |r| r.get::<_, bool>(0)).optional()? {
            Some(visible) => out.push((id.clone(), visible)),
            None => return Ok(Err(id.clone())),
        }
    }
    Ok(Ok(out))
}

/// What an account may do with a playlist.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    Owner,
    /// Invited: edits the songs.
    Member,
    /// Neither: at most listens, when it is public.
    Other,
}

/// None: no such playlist.
pub fn role(c: &Connection, playlist: &str, user: &str) -> rusqlite::Result<Option<Role>> {
    c.prepare_cached(
        "SELECT owner_id = ?2, EXISTS (SELECT 1 FROM playlist_member WHERE playlist_id = ?1 AND user_id = ?2)
           FROM playlist WHERE id = ?1",
    )?
    .query_row([playlist, user], |r| {
        Ok(match (r.get(0)?, r.get(1)?) {
            (true, _) => Role::Owner,
            (_, true) => Role::Member,
            _ => Role::Other,
        })
    })
    .optional()
}

/// The owner and the members of a playlist: whom its changes concern.
pub fn audience(c: &Connection, playlist: &str) -> rusqlite::Result<Vec<String>> {
    c.prepare_cached(
        "SELECT owner_id FROM playlist WHERE id = ?1
         UNION SELECT user_id FROM playlist_member WHERE playlist_id = ?1",
    )?
    .query_map([playlist], |r| r.get(0))?
    .collect()
}

fn name_of(c: &Connection, playlist: &str) -> rusqlite::Result<(String, String)> {
    c.query_row(
        "SELECT name, comment FROM playlist WHERE id = ?1",
        [playlist],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
}

enum EditError {
    Missing,
    NotOwner,
    UnknownSong(String),
}

impl From<EditError> for ApiError {
    fn from(e: EditError) -> Self {
        match e {
            EditError::Missing => ApiError::not_found("Playlist"),
            EditError::NotOwner => ApiError::forbidden(),
            EditError::UnknownSong(id) => {
                ApiError::new(Code::NotFound, format!("Song not found: {id}"))
            }
        }
    }
}

/// The role of an account that may edit the songs.
fn check_editor(
    tx: &Transaction,
    playlist: &str,
    user: &str,
) -> rusqlite::Result<Result<Role, EditError>> {
    Ok(match role(tx, playlist, user)? {
        None => Err(EditError::Missing),
        Some(Role::Other) => Err(EditError::NotOwner),
        Some(role) => Ok(role),
    })
}

/// A list saved from what its author saw at `seen` (the playlist's `changed`), while others, or
/// another of its devices, may have edited it: what was added since stays, at the end; what was
/// removed does not come back.
fn merge_since(old: &[Entry], new: Vec<(String, bool)>, seen: &str) -> Vec<(String, bool)> {
    let mut left: HashMap<&str, usize> = HashMap::new();
    for e in old {
        *left.entry(&e.track_id).or_default() += 1;
    }
    let mut out: Vec<(String, bool)> = new
        .into_iter()
        .filter(|(id, _)| match left.get_mut(id.as_str()) {
            Some(n) if *n > 0 => {
                *n -= 1;
                true
            }
            _ => false,
        })
        .collect();
    let kept: std::collections::HashSet<String> = out.iter().map(|(id, _)| id.clone()).collect();
    out.extend(
        old.iter()
            .filter(|e| {
                e.visible && model::iso(e.added_at).as_str() > seen && !kept.contains(&e.track_id)
            })
            .map(|e| (e.track_id.clone(), true)),
    );
    out
}

/// The positions to remove, when the client says which song it saw at each (`ids`, in the same
/// order): moved meanwhile, the song is found again; already gone, nothing is removed.
fn check_removed(entries: &[Entry], indexes: Vec<usize>, ids: &[String]) -> Vec<usize> {
    if ids.len() != indexes.len() {
        return indexes;
    }
    let shown: Vec<&str> = entries
        .iter()
        .filter(|e| e.visible)
        .map(|e| e.track_id.as_str())
        .collect();
    let mut out = Vec::new();
    for (index, id) in indexes.into_iter().zip(ids) {
        let nearest = (0..shown.len())
            .filter(|i| shown[*i] == id && !out.contains(i))
            .min_by_key(|i| i.abs_diff(index));
        out.extend(nearest);
    }
    out
}

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or_default()
}

fn list(ctx: &Ctx, name: &str) -> Vec<String> {
    ctx.params
        .all(name)
        .into_iter()
        .filter(|v| !v.is_empty())
        .map(str::to_owned)
        .collect()
}

/// `createPlaylist`: a new playlist (`name`), or, with `playlistId`, all its songs replaced
/// (how clients reorder). Answers the playlist. `seen` (its `changed` when the client read it):
/// the edit is merged with what others did since.
pub async fn create_playlist(ctx: &Ctx) -> Reply {
    let existing = ctx
        .params
        .get("playlistId")
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    let name = ctx
        .params
        .get("name")
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    if existing.is_none() && name.is_none() {
        return Err(ApiError::missing("name"));
    }
    let songs = online::resolve_tracks(ctx, list(ctx, "songId")).await?;
    let seen = ctx
        .params
        .get("seen")
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    let import = ctx.state.imports.is_some();
    let action = if existing.is_some() {
        PlaylistAction::Updated
    } else {
        PlaylistAction::Created
    };
    let user = ctx.user.id.clone();
    let result = ctx
        .state
        .db
        .call(move |c| {
            let tx = c.transaction()?;
            let id = match existing {
                Some(id) => {
                    let role = match check_editor(&tx, &id, &user)? {
                        Ok(role) => role,
                        Err(e) => return Ok(Err(e)),
                    };
                    if let Some(name) = &name {
                        if role != Role::Owner && *name != name_of(&tx, &id)?.0 {
                            return Ok(Err(EditError::NotOwner));
                        }
                        tx.prepare_cached("UPDATE playlist SET name = ?2 WHERE id = ?1")?
                            .execute([&id, name])?;
                    }
                    id
                }
                None => {
                    let id = crate::ids::new_playlist_id();
                    tx.prepare_cached(
                        "INSERT INTO playlist(id, owner_id, name) VALUES (?1, ?2, ?3)",
                    )?
                    .execute(params![id, user, name])?;
                    id
                }
            };
            let new = match songs_to_add(&tx, &songs)? {
                Ok(new) => new,
                Err(song) => return Ok(Err(EditError::UnknownSong(song))),
            };
            queue_imports(&tx, import, &new, &user)?;
            let old = entries(&tx, &id)?;
            let new = match &seen {
                Some(seen) => merge_since(&old, new, seen),
                None => new,
            };
            save_entries(&tx, &id, &replace_visible(&old, new, now(), &user))?;
            let pl = load(&tx, &id, &user)?;
            let audience = audience(&tx, &id)?;
            tx.commit()?;
            Ok(Ok((pl, audience)))
        })
        .await?;
    let (pl, audience) = result?;
    let pl = pl.ok_or_else(|| ApiError::not_found("Playlist"))?;
    wake_imports(ctx);
    let id = pl["id"].as_str().unwrap_or_default();
    tell(ctx, audience, id, action);
    Ok(one("playlist", pl))
}

/// `updatePlaylist`: name, comment, public flag, songs removed (`songIndexToRemove`, applied
/// first) and added at the end (`songIdToAdd`). `songIdRemoved`: the song seen at each position to
/// remove, so that another edit meanwhile does not make it remove a different one.
pub async fn update_playlist(ctx: &Ctx) -> Reply {
    let id = ctx.params.require("playlistId")?.to_owned();
    let name = ctx.params.get("name").map(str::to_owned);
    let comment = ctx.params.get("comment").map(str::to_owned);
    let public = ctx.params.get("public").map(|v| v == "true");
    // A user without the right keeps their playlists private.
    let public = match public {
        Some(true) if !ctx.limits().await.can_public_playlists => Some(false),
        p => p,
    };
    let add = online::resolve_tracks(ctx, list(ctx, "songIdToAdd")).await?;
    let import = ctx.state.imports.is_some();
    let changed = id.clone();
    let remove: Vec<usize> = ctx
        .params
        .all("songIndexToRemove")
        .into_iter()
        .filter_map(|v| v.parse().ok())
        .collect();
    let removed = list(ctx, "songIdRemoved");
    let user = ctx.user.id.clone();
    let result = ctx
        .state
        .db
        .call(move |c| {
            let tx = c.transaction()?;
            let role = match check_editor(&tx, &id, &user)? {
                Ok(role) => role,
                Err(e) => return Ok(Err(e)),
            };
            if role != Role::Owner {
                // Sent unchanged by clients that save everything at once: accepted.
                let (old_name, old_comment) = name_of(&tx, &id)?;
                if name
                    .as_ref()
                    .is_some_and(|n| !n.is_empty() && *n != old_name)
                    || comment.as_ref().is_some_and(|c| *c != old_comment)
                    || public.is_some()
                {
                    return Ok(Err(EditError::NotOwner));
                }
            }
            let new = match songs_to_add(&tx, &add)? {
                Ok(new) => new,
                Err(song) => return Ok(Err(EditError::UnknownSong(song))),
            };
            queue_imports(&tx, import, &new, &user)?;
            if let Some(name) = name.filter(|n| !n.is_empty()) {
                tx.prepare_cached("UPDATE playlist SET name = ?2 WHERE id = ?1")?
                    .execute([&id, &name])?;
            }
            if let Some(comment) = comment {
                tx.prepare_cached("UPDATE playlist SET comment = ?2 WHERE id = ?1")?
                    .execute([&id, &comment])?;
            }
            if let Some(public) = public {
                tx.prepare_cached("UPDATE playlist SET public = ?2 WHERE id = ?1")?
                    .execute(params![id, public])?;
            }
            let at = now();
            let old = entries(&tx, &id)?;
            let remove = check_removed(&old, remove, &removed);
            let mut list = remove_visible(old, &remove);
            list.extend(new.into_iter().map(|(track_id, visible)| Entry {
                track_id,
                added_at: at,
                added_by: Some(user.clone()),
                visible,
            }));
            save_entries(&tx, &id, &list)?;
            let audience = audience(&tx, &id)?;
            tx.commit()?;
            Ok(Ok(audience))
        })
        .await?;
    let audience = result?;
    wake_imports(ctx);
    tell(ctx, audience, &changed, PlaylistAction::Updated);
    Ok(Default::default())
}

/// Songs put in a playlist are imported when they have no file (see `library::import`).
fn queue_imports(
    tx: &Transaction,
    enabled: bool,
    songs: &[(String, bool)],
    user: &str,
) -> rusqlite::Result<()> {
    if enabled {
        for (track, _) in songs {
            import::queue(tx, track, Some(user))?;
        }
    }
    Ok(())
}

/// The devices of everyone the playlist concerns learn the change.
fn tell(ctx: &Ctx, audience: Vec<String>, id: &str, action: PlaylistAction) {
    for user in audience {
        ctx.emit_to(
            &user,
            Event::Playlist {
                id: id.to_owned(),
                action,
            },
        );
    }
}

fn wake_imports(ctx: &Ctx) {
    if let Some(imports) = &ctx.state.imports {
        imports.wake();
    }
}

pub async fn delete_playlist(ctx: &Ctx) -> Reply {
    let id = ctx.params.require("id")?.to_owned();
    let deleted = id.clone();
    let user = ctx.user.id.clone();
    let result = ctx
        .state
        .db
        .call(move |c| {
            let tx = c.transaction()?;
            match check_editor(&tx, &id, &user)? {
                Ok(Role::Owner) => {}
                Ok(_) => return Ok(Err(EditError::NotOwner)),
                Err(e) => return Ok(Err(e)),
            }
            let audience = audience(&tx, &id)?;
            tx.prepare_cached("DELETE FROM playlist WHERE id = ?1")?
                .execute([&id])?;
            tx.commit()?;
            Ok(Ok(audience))
        })
        .await?;
    tell(ctx, result?, &deleted, PlaylistAction::Deleted);
    Ok(Default::default())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn e(id: &str, visible: bool) -> Entry {
        Entry {
            track_id: id.into(),
            added_at: 1,
            added_by: None,
            visible,
        }
    }

    fn ids(list: &[Entry]) -> Vec<&str> {
        list.iter().map(|e| e.track_id.as_str()).collect()
    }

    #[test]
    fn removing_counts_visible_entries_only() {
        // Seen by the client: a, c, d (b and x have no file).
        let list = vec![
            e("a", true),
            e("b", false),
            e("c", true),
            e("x", false),
            e("d", true),
        ];
        assert_eq!(
            ids(&remove_visible(list.clone(), &[1])),
            ["a", "b", "x", "d"]
        );
        assert_eq!(ids(&remove_visible(list, &[0, 2, 9])), ["b", "c", "x"]);
    }

    #[test]
    fn reordering_keeps_hidden_entries_after_their_track() {
        let old = vec![
            e("h0", false),
            e("a", true),
            e("b", false),
            e("c", true),
            e("x", false),
        ];
        let new = vec![("c".into(), true), ("a".into(), true), ("n".into(), true)];
        let out = replace_visible(&old, new, 9, "me");
        assert_eq!(ids(&out), ["h0", "c", "x", "a", "b", "n"]);
        assert_eq!(out[1].added_at, 1, "an entry kept keeps its date");
        assert_eq!(out[5].added_at, 9);
        assert_eq!(out[1].added_by, None);
        assert_eq!(out[5].added_by.as_deref(), Some("me"));
        // Its visible track removed: the hidden one goes to the end.
        let out = replace_visible(&old, vec![("c".into(), true)], 9, "me");
        assert_eq!(ids(&out), ["h0", "c", "x", "b"]);
    }

    #[test]
    fn a_late_save_keeps_what_others_did() {
        // I saw a, b, c at 1; since, someone added n and removed b.
        let mut n = e("n", true);
        n.added_at = 5;
        n.added_by = Some("other".into());
        let now = vec![e("a", true), e("c", true), n];
        let mine = ["c", "b", "a"].map(|id| (id.to_owned(), true)).to_vec();
        let out = merge_since(&now, mine, &model::iso(1));
        let ids: Vec<_> = out.iter().map(|(id, _)| id.as_str()).collect();
        assert_eq!(ids, ["c", "a", "n"]);
    }

    #[test]
    fn a_late_save_keeps_what_my_other_device_added() {
        let mut n = e("n", true);
        n.added_at = 5;
        n.added_by = Some("me".into());
        let now = vec![e("a", true), e("b", true), n];
        let mine = ["b", "a"].map(|id| (id.to_owned(), true)).to_vec();
        let out = merge_since(&now, mine, &model::iso(1));
        let ids: Vec<_> = out.iter().map(|(id, _)| id.as_str()).collect();
        assert_eq!(ids, ["b", "a", "n"]);
    }

    #[test]
    fn removing_finds_the_song_the_client_saw() {
        let list = vec![e("n", true), e("a", true), e("h", false), e("b", true)];
        assert_eq!(check_removed(&list, vec![0], &["a".into()]), [1]);
        assert_eq!(check_removed(&list, vec![0], &["gone".into()]), [0usize; 0]);
        assert_eq!(check_removed(&list, vec![0], &[]), [0]);
    }
}

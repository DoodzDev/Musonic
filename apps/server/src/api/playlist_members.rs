//! Members of a shared playlist (ADR-034). The owner invites accounts of this server by their
//! name; a member can leave.
//!
//! | Route | |
//! |---|---|
//! | `GET /v1/playlists/{id}/members` | [`PlaylistMembers`], for the owner and the members |
//! | `PUT /v1/playlists/{id}/members` | `{username}`: the owner invites |
//! | `DELETE /v1/playlists/{id}/members/{user}` | The owner removes (user id), or a member leaves |

use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    routing::{delete, get},
};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::json;
use ts_rs::TS;

use super::{ApiError, Auth, Reply};
use crate::{
    events::{Event, PlaylistAction},
    server::AppState,
    subsonic::playlists::{Role, audience, role},
    users::avatar::Avatar,
};

/// More would make every edit slow to announce.
const MAX_MEMBERS: i64 = 50;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/v1/playlists/{id}/members", get(list).put(invite))
        .route("/v1/playlists/{id}/members/{user}", delete(remove))
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PlaylistMember {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub avatar: Option<Avatar>,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PlaylistMembers {
    pub owner: PlaylistMember,
    /// By name.
    pub members: Vec<PlaylistMember>,
}

fn not_found() -> ApiError {
    ApiError(StatusCode::NOT_FOUND, "no such playlist".into())
}

fn not_allowed() -> ApiError {
    ApiError(StatusCode::FORBIDDEN, "not allowed".into())
}

fn read(c: &Connection, playlist: &str) -> rusqlite::Result<PlaylistMembers> {
    let member = |r: &rusqlite::Row| {
        let avatar: Option<String> = r.get(3)?;
        Ok(PlaylistMember {
            id: r.get(0)?,
            username: r.get(1)?,
            display_name: r.get(2)?,
            avatar: avatar.and_then(|a| serde_json::from_str(&a).ok()),
        })
    };
    Ok(PlaylistMembers {
        owner: c.query_row(
            "SELECT u.id, u.username, u.display_name, u.avatar FROM playlist p
               JOIN user u ON u.id = p.owner_id WHERE p.id = ?1",
            [playlist],
            member,
        )?,
        members: c
            .prepare_cached(
                "SELECT u.id, u.username, u.display_name, u.avatar FROM playlist_member m
                   JOIN user u ON u.id = m.user_id WHERE m.playlist_id = ?1
                  ORDER BY u.username COLLATE NOCASE",
            )?
            .query_map([playlist], member)?
            .collect::<rusqlite::Result<_>>()?,
    })
}

async fn list(State(state): State<AppState>, auth: Auth, Path(id): Path<String>) -> Reply {
    let user = auth.user.id;
    state
        .db
        .call(move |c| {
            Ok(match role(c, &id, &user)? {
                Some(Role::Owner | Role::Member) => Some(read(c, &id)?),
                _ => None,
            })
        })
        .await?
        .map(|m| Json(json!(m)))
        .ok_or_else(not_found)
}

#[derive(Deserialize)]
struct Invite {
    username: String,
}

enum Refused {
    NotFound,
    NotAllowed,
    /// No such account, or it cannot be invited.
    Account,
    Full,
}

impl From<Refused> for ApiError {
    fn from(r: Refused) -> Self {
        match r {
            Refused::NotFound => not_found(),
            Refused::NotAllowed => not_allowed(),
            Refused::Account => ApiError(
                StatusCode::UNPROCESSABLE_ENTITY,
                "no such account on this server".into(),
            ),
            Refused::Full => ApiError(StatusCode::CONFLICT, "too many members".into()),
        }
    }
}

async fn invite(
    State(state): State<AppState>,
    auth: Auth,
    Path(id): Path<String>,
    Json(body): Json<Invite>,
) -> Reply {
    // The right to make playlists public is the right to share them.
    if !state
        .users
        .limits(&auth.user.id)
        .await?
        .can_public_playlists
    {
        return Err(not_allowed());
    }
    let (owner, playlist) = (auth.user.id, id.clone());
    let done = state
        .db
        .call(move |c| {
            let tx = c.transaction()?;
            match role(&tx, &id, &owner)? {
                Some(Role::Owner) => {}
                Some(Role::Member) => return Ok(Err(Refused::NotAllowed)),
                _ => return Ok(Err(Refused::NotFound)),
            }
            let found: Option<String> = tx
                .query_row(
                    "SELECT id FROM user WHERE username = ?1 COLLATE NOCASE AND suspended = 0",
                    [body.username.trim()],
                    |r| r.get(0),
                )
                .optional()?;
            let Some(user) = found.filter(|u| *u != owner) else {
                return Ok(Err(Refused::Account));
            };
            let members: i64 = tx.query_row(
                "SELECT count(*) FROM playlist_member WHERE playlist_id = ?1",
                [&id],
                |r| r.get(0),
            )?;
            if members >= MAX_MEMBERS {
                return Ok(Err(Refused::Full));
            }
            tx.execute(
                "INSERT INTO playlist_member(playlist_id, user_id) VALUES (?1, ?2) ON CONFLICT DO NOTHING",
                [&id, &user],
            )?;
            let answer = (read(&tx, &id)?, audience(&tx, &id)?);
            tx.commit()?;
            Ok(Ok(answer))
        })
        .await?;
    let (members, audience) = done?;
    tell(&state, &audience, &playlist, PlaylistAction::Updated);
    Ok(Json(json!(members)))
}

async fn remove(
    State(state): State<AppState>,
    auth: Auth,
    Path((id, user)): Path<(String, String)>,
) -> Reply {
    let (me, playlist, gone) = (auth.user.id, id.clone(), user.clone());
    let done = state
        .db
        .call(move |c| {
            let tx = c.transaction()?;
            match role(&tx, &id, &me)? {
                Some(Role::Owner) => {}
                Some(Role::Member) if me == user => {}
                Some(Role::Member) => return Ok(Err(Refused::NotAllowed)),
                _ => return Ok(Err(Refused::NotFound)),
            }
            let left = tx.execute(
                "DELETE FROM playlist_member WHERE playlist_id = ?1 AND user_id = ?2",
                [&id, &user],
            )?;
            let answer = (read(&tx, &id)?, audience(&tx, &id)?, left > 0);
            tx.commit()?;
            Ok(Ok(answer))
        })
        .await?;
    let (members, audience, left) = done?;
    // Not a member (the owner, an account already out): nothing changed for anyone.
    if left {
        tell(&state, &audience, &playlist, PlaylistAction::Updated);
        // For the one who left, the playlist is gone.
        tell(&state, &[gone], &playlist, PlaylistAction::Deleted);
    }
    Ok(Json(json!(members)))
}

fn tell(state: &AppState, users: &[String], id: &str, action: PlaylistAction) {
    for user in users {
        state.events.emit(
            user,
            None,
            Event::Playlist {
                id: id.to_owned(),
                action,
            },
        );
    }
}

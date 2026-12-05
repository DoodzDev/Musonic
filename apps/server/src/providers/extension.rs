//! Audio extensions over HTTP (ADR-030, protocol v1, prototype).
//!
//! An extension is a program of its own, in any language, running next to the server. The
//! server asks it for a track, then reads the file by byte ranges, exactly as from a provider
//! built into the binary: the shared segment cache stays in the server.
//!
//! - `POST /api/v1/audio/resolve` with the track → `200` and a session (size, format,
//!   quality), or `204`: "I do not have this track" (the next provider is asked).
//! - `GET /api/v1/audio/sessions/{id}` with a standard `Range` header → `206`.
//! - `DELETE /api/v1/audio/sessions/{id}` frees the session.
//!
//! Every request carries `Authorization: Bearer <token>`, a secret the server generates for
//! each extension. [`reference`] turns any [`AudioProvider`] into such an extension: it is the
//! reference implementation, and the other side of the benchmark (`examples/extension_bench`).

use std::sync::Arc;

use anyhow::{Context, Result, bail, ensure};
use async_trait::async_trait;
use bytes::Bytes;
use reqwest::{StatusCode, header};
use serde::{Deserialize, Serialize};

use super::{AudioFormat, AudioProvider, Quality, RangeFetcher, RemoteAudio, TrackQuery};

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
    pub duration_seconds: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wanted {
    pub quality: Quality,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveRequest {
    pub track: ResolveTrack,
    pub wanted: Wanted,
}

/// What an extension answers when it has the track.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveAnswer {
    pub session_id: String,
    pub size: u64,
    pub format: AudioFormat,
    pub quality: Quality,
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

/// An extension the server talks to.
pub struct HttpExtension {
    http: reqwest::Client,
    base: String,
    token: String,
}

impl HttpExtension {
    /// `base` is the extension's address, such as `http://my-extension:8080`. Redirects are
    /// refused: the address the administrator typed is the only one called.
    pub fn new(base: &str, token: &str) -> Result<Self> {
        Self::build(base, token, true)
    }

    /// Opens a new connection for every request: only to measure that cost (benchmark).
    #[doc(hidden)]
    pub fn without_connection_reuse(base: &str, token: &str) -> Result<Self> {
        Self::build(base, token, false)
    }

    fn build(base: &str, token: &str, reuse: bool) -> Result<Self> {
        let mut http = reqwest::Client::builder()
            .connect_timeout(std::time::Duration::from_millis(500))
            .redirect(reqwest::redirect::Policy::none())
            .tcp_nodelay(true)
            .no_proxy();
        if !reuse {
            http = http.pool_max_idle_per_host(0);
        }
        Ok(Self {
            http: http.build()?,
            base: base.trim_end_matches('/').to_owned(),
            token: token.to_owned(),
        })
    }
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
            .send()
            .await?;
        ensure!(
            res.status() == StatusCode::PARTIAL_CONTENT,
            "range {start}-{end}: HTTP {}",
            res.status()
        );
        let data = res.bytes().await?;
        ensure!(
            data.len() as u64 == end - start + 1,
            "range {start}-{end}: {} bytes",
            data.len()
        );
        Ok(data)
    }
}

#[async_trait]
impl AudioProvider for HttpExtension {
    fn id(&self) -> &'static str {
        "extension"
    }

    async fn open(&self, track: &TrackQuery, wanted: Quality) -> Result<Option<RemoteAudio>> {
        let res = self
            .http
            .post(format!("{}/api/v1/audio/resolve", self.base))
            .bearer_auth(&self.token)
            .json(&ResolveRequest {
                track: track.into(),
                wanted: Wanted { quality: wanted },
            })
            .send()
            .await?;
        match res.status() {
            StatusCode::NO_CONTENT => return Ok(None),
            StatusCode::OK => {}
            other => bail!("extension: HTTP {other}"),
        }
        let answer: ResolveAnswer = res.json().await.context("extension: bad answer")?;
        ensure!(answer.size > 0, "extension: empty file");
        ensure!(answer.quality <= wanted, "extension: better than asked");
        ensure!(
            !answer.session_id.is_empty()
                && answer.session_id.len() <= 128
                && answer
                    .session_id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_'),
            "extension: bad session id"
        );
        Ok(Some(RemoteAudio {
            size: answer.size,
            format: answer.format,
            quality: answer.quality,
            fetcher: Arc::new(SessionFetcher {
                http: self.http.clone(),
                url: format!("{}/api/v1/audio/sessions/{}", self.base, answer.session_id),
                token: self.token.clone(),
            }),
        }))
    }
}

/// The reference extension: serves any [`AudioProvider`] over the protocol.
pub mod reference {
    use std::{
        collections::HashMap,
        sync::{Arc, Mutex},
    };

    use axum::{
        Json, Router,
        extract::{Path, State},
        http::{HeaderMap, StatusCode, header},
        response::{IntoResponse, Response},
        routing::{get, post},
    };

    use super::{ResolveAnswer, ResolveRequest};
    use crate::providers::{AudioProvider, RemoteAudio};

    struct Ext {
        provider: Arc<dyn AudioProvider>,
        token: String,
        sessions: Mutex<HashMap<String, RemoteAudio>>,
    }

    /// The extension's routes, for `provider`, accepting `token`.
    pub fn router(provider: Arc<dyn AudioProvider>, token: &str) -> Router {
        let ext = Arc::new(Ext {
            provider,
            token: token.to_owned(),
            sessions: Mutex::default(),
        });
        Router::new()
            .route("/api/v1/audio/resolve", post(resolve))
            .route(
                "/api/v1/audio/sessions/{id}",
                get(read).head(read).delete(free),
            )
            .with_state(ext)
    }

    fn authorized(ext: &Ext, headers: &HeaderMap) -> bool {
        headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "))
            .is_some_and(|t| t == ext.token)
    }

    async fn resolve(
        State(ext): State<Arc<Ext>>,
        headers: HeaderMap,
        Json(req): Json<ResolveRequest>,
    ) -> Response {
        if !authorized(&ext, &headers) {
            return StatusCode::UNAUTHORIZED.into_response();
        }
        match ext
            .provider
            .open(&req.track.into(), req.wanted.quality)
            .await
        {
            Ok(None) => StatusCode::NO_CONTENT.into_response(),
            Err(e) => (StatusCode::BAD_GATEWAY, e.to_string()).into_response(),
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

    fn range(headers: &HeaderMap, size: u64) -> Option<(u64, u64)> {
        let spec = headers
            .get(header::RANGE)?
            .to_str()
            .ok()?
            .strip_prefix("bytes=")?;
        let (a, b) = spec.split_once('-')?;
        let start: u64 = a.parse().ok()?;
        let end: u64 = if b.is_empty() {
            size - 1
        } else {
            b.parse::<u64>().ok()?.min(size - 1)
        };
        (start <= end).then_some((start, end))
    }

    async fn read(
        State(ext): State<Arc<Ext>>,
        Path(id): Path<String>,
        headers: HeaderMap,
    ) -> Response {
        if !authorized(&ext, &headers) {
            return StatusCode::UNAUTHORIZED.into_response();
        }
        let Some((size, format, fetcher)) = ext
            .sessions
            .lock()
            .unwrap()
            .get(&id)
            .map(|a| (a.size, a.format, a.fetcher.clone()))
        else {
            return StatusCode::NOT_FOUND.into_response();
        };
        let Some((start, end)) = range(&headers, size) else {
            return (
                StatusCode::RANGE_NOT_SATISFIABLE,
                [(header::ACCEPT_RANGES, "bytes")],
            )
                .into_response();
        };
        match fetcher.fetch(start, end).await {
            Ok(data) => (
                StatusCode::PARTIAL_CONTENT,
                [
                    (header::CONTENT_TYPE, format.mime().to_owned()),
                    (header::CONTENT_RANGE, format!("bytes {start}-{end}/{size}")),
                ],
                data,
            )
                .into_response(),
            Err(e) => (StatusCode::BAD_GATEWAY, e.to_string()).into_response(),
        }
    }

    async fn free(
        State(ext): State<Arc<Ext>>,
        Path(id): Path<String>,
        headers: HeaderMap,
    ) -> StatusCode {
        if !authorized(&ext, &headers) {
            return StatusCode::UNAUTHORIZED;
        }
        ext.sessions.lock().unwrap().remove(&id);
        StatusCode::NO_CONTENT
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::{HttpExtension, reference};
    use crate::providers::{
        AudioFormat, AudioProvider, MemoryProvider, Quality, TrackQuery, conformance,
    };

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

    #[tokio::test]
    async fn an_extension_serves_like_a_built_in_provider() {
        let data: Vec<u8> = (0..3_000_000u32).map(|i| (i % 251) as u8).collect();
        let inner = Arc::new(MemoryProvider::default().with(
            "t1",
            data.clone(),
            AudioFormat::Mp3,
            Quality::Mp3_320,
        ));
        let base = serve(reference::router(inner, "secret")).await;
        let ext = HttpExtension::new(&base, "secret").unwrap();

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
        let wrong = HttpExtension::new(&base, "not the token").unwrap();
        assert!(wrong.open(&track("t1"), Quality::Flac).await.is_err());

        conformance::check(&ext, &track("t1"), &track("absent"))
            .await
            .unwrap();
    }
}

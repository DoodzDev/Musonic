/**
 * @file deezer.ts
 * @description Deezer public API helper. Metadata enrichment only — no streaming.
 *   No API key required (public endpoints). Tracks are streamed via OctoFiesta,
 *   which accepts Deezer IDs as Subsonic IDs transparently.
 * @author DoodzProg
 * @version 1.1.1
 * @license CC-BY-NC-4.0
 */

import {isArtistName} from '@musonic/core/tidy';

const BASE = 'https://api.deezer.com';
const TIMEOUT_MS = 8000;

// ─── Types ───────────────────────────────────────────────────────────────────

export type DeezerTrack = {
  id: number;
  title: string;
  duration: number;
  artist: {id: number; name: string; picture_medium: string};
  /** `cover_medium` is null for an album without a cover. */
  album: {id: number; title: string; cover_medium: string | null};
  isSingle?: boolean;
};

export type DeezerArtist = {
  id: number;
  name: string;
  picture_medium: string;
  /** 500 px. */
  picture_big?: string;
  /** 1000 px: only for the full-width artist photo. */
  picture_xl: string;
  /** Number of fans: tells namesakes apart. */
  nb_fan?: number;
};

type DeezerAlbumDetail = {
  id: number;
  nb_tracks: number;
  record_type: string;
};

// ─── Internal fetch helper ────────────────────────────────────────────────────

async function deezerFetch<T>(path: string): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${path}`, {signal: controller.signal});
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.error) return null;
    return data as T;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

// ─── Items the screens can show ───────────────────────────────────────────────

/** Deezer leaves some fields null (#38): items without an id or a name are dropped. */
function usableArtists(items: DeezerArtist[] | null | undefined): DeezerArtist[] {
  return Array.isArray(items) ? items.filter(a => a?.id && a.name) : [];
}

function usableTracks(items: DeezerTrack[] | null | undefined): DeezerTrack[] {
  return Array.isArray(items) ? items.filter(t => t?.id && t.title && t.artist?.name && t.album?.id) : [];
}

// ─── Session caches — Promise-based so concurrent callers share one request ──

const artistCache = new Map<string, Promise<DeezerArtist | null>>();
const albumCache = new Map<number, Promise<DeezerAlbumDetail | null>>();

/**
 * The artist a name refers to among search results: same name (case and
 * accents ignored) with the most fans, so a namesake with a handful of fans
 * is never picked over the real artist. Falls back on the first result.
 */
export function pickArtist(results: readonly DeezerArtist[], name: string): DeezerArtist | null {
  const fold = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const wanted = fold(name);
  const same = results.filter(a => fold(a.name) === wanted);
  if (same.length === 0) return results[0] ?? null;
  return same.reduce((best, a) => ((a.nb_fan ?? 0) > (best.nb_fan ?? 0) ? a : best));
}

// The artist a name refers to (see pickArtist), cached by lowercased name.
function searchArtist(name: string): Promise<DeezerArtist | null> {
  if (!isArtistName(name)) return Promise.resolve(null);
  const key = name.toLowerCase().trim();
  if (artistCache.has(key)) return artistCache.get(key)!;
  const promise = deezerFetch<{data: DeezerArtist[]}>(
    `/search/artist?q=${encodeURIComponent(name)}`,
  ).then(data => pickArtist(usableArtists(data?.data), name));
  artistCache.set(key, promise);
  return promise;
}

// ─── Artist images ────────────────────────────────────────────────────────────

/** The artist's photo: `hero` for the full-width one (1000 px), else 500 px (bubbles, cards). */
export async function getArtistImage(artistName: string, hero = false): Promise<string | null> {
  const artist = await searchArtist(artistName);
  return (hero ? artist?.picture_xl : artist?.picture_big) || artist?.picture_xl || artist?.picture_medium || null;
}

// ─── Artist lookup ────────────────────────────────────────────────────────────

export async function getDeezerArtistId(artistName: string): Promise<number | null> {
  const artist = await searchArtist(artistName);
  return artist?.id ?? null;
}

// ─── Artist top tracks ────────────────────────────────────────────────────────

export async function getDeezerArtistTopTracks(
  artistId: number,
  limit = 10,
): Promise<DeezerTrack[]> {
  const data = await deezerFetch<{data: DeezerTrack[]}>(
    `/artist/${artistId}/top?limit=${limit}`,
  );
  return usableTracks(data?.data);
}

// ─── Related artists ──────────────────────────────────────────────────────────

export async function getDeezerRelatedArtists(artistId: number, limit?: number): Promise<DeezerArtist[]> {
  const data = await deezerFetch<{data: DeezerArtist[]}>(`/artist/${artistId}/related`);
  const results = usableArtists(data?.data);
  return limit ? results.slice(0, limit) : results;
}

// ─── Album detail (internal — used for enrichment) ────────────────────────────

async function getDeezerAlbum(albumId: number): Promise<DeezerAlbumDetail | null> {
  if (albumCache.has(albumId)) return albumCache.get(albumId)!;
  const promise = deezerFetch<DeezerAlbumDetail>(`/album/${albumId}`);
  albumCache.set(albumId, promise);
  return promise;
}

// ─── Enrich tracks with Single/Album type ─────────────────────────────────────

/**
 * Batch-fetches unique album details and annotates each track with `isSingle`.
 * A track is a single when record_type === 'single' OR the album has only 1 track.
 * Falls back to false (album behavior) on fetch failure.
 */
export async function enrichTracksWithAlbumType(
  tracks: DeezerTrack[],
): Promise<DeezerTrack[]> {
  if (tracks.length === 0) return tracks;

  const uniqueAlbumIds = [...new Set(tracks.map(t => t.album.id))];
  const results = await Promise.all(
    uniqueAlbumIds.map(id => getDeezerAlbum(id).catch(() => null)),
  );

  const albumMap = new Map<number, DeezerAlbumDetail | null>();
  uniqueAlbumIds.forEach((id, i) => albumMap.set(id, results[i]));

  return tracks.map(t => {
    const detail = albumMap.get(t.album.id);
    const isSingle = detail
      ? detail.record_type === 'single' || detail.nb_tracks === 1
      : false;
    return {...t, isSingle};
  });
}

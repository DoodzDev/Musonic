/**
 * @file library.ts
 * @description The library's own settings, as in the app: sort (recent, added,
 *   alphabetical), grid or list, pinned entries kept on top, and when each
 *   playlist, album and artist was last played (for "Recent"). Kept in this
 *   browser; an entry is `playlist:<id>`, `album:<id>` or `artist:<id>`.
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

import type { Album, Artist, CardItem, Song } from '@musonic/core';
import { pref } from '../player/prefs.ts';

export type LibrarySort = 'recent' | 'added' | 'alpha';
export const LIBRARY_SORTS: LibrarySort[] = ['recent', 'added', 'alpha'];

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isTimes = (v: unknown): v is Record<string, number> =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => typeof x === 'number');

export const librarySort = pref<LibrarySort>('musonic.librarySort', 'recent', (v): v is LibrarySort => LIBRARY_SORTS.includes(v as LibrarySort));
export const libraryGrid = pref('musonic.libraryGrid', true, (v): v is boolean => typeof v === 'boolean');
export const pinnedEntries = pref<string[]>('musonic.libraryPinned', [], isStrings);
const playedAt = pref<Record<string, number>>('musonic.libraryPlayedAt', {}, isTimes);
/** Entries remembered for "Recent": enough for any library page. */
const PLAYED_KEEP = 300;

/** Library key of a card, or null for what the library does not list (a mix, a song…). */
export function entryOf(item: CardItem): string | null {
  if (item.type === 'playlist') return `playlist:${item.playlist.id}`;
  if (item.type === 'album') return `album:${item.album.id}`;
  if (item.type === 'artist') return `artist:${item.artist.id}`;
  return null;
}

export function togglePinned(key: string): boolean {
  const now = pinnedEntries.get();
  const pinned = !now.includes(key);
  pinnedEntries.set(pinned ? [key, ...now] : now.filter((k) => k !== key));
  return pinned;
}

/** A queue source (`album:12`…) was started: it moves up in "Recent". */
export function notePlayed(source: string | null): void {
  if (!source || !/^(playlist|album|artist):/.test(source)) return;
  const all = { ...playedAt.get(), [source]: Date.now() };
  const kept = Object.entries(all).sort((a, b) => b[1] - a[1]).slice(0, PLAYED_KEEP);
  playedAt.set(Object.fromEntries(kept));
}

/** Lower case without accents, to search and sort names (as the app). */
export function fold(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export interface Entry {
  key: string;
  name: string;
  /** Searched too: an album's artist. */
  artist?: string;
  item: CardItem;
}

/** The app's sort: the chosen order, pinned entries on top (in that order), then the search. */
export function arrange(entries: readonly Entry[], sort: LibrarySort, pinned: readonly string[], query: string): Entry[] {
  const played = playedAt.get();
  const indexed = entries.map((e, i) => ({ e, i }));
  if (sort === 'recent') indexed.sort((a, b) => (played[b.e.key] ?? 0) - (played[a.e.key] ?? 0) || a.i - b.i);
  else if (sort === 'alpha') indexed.sort((a, b) => fold(a.e.name).localeCompare(fold(b.e.name)) || a.i - b.i);
  const sorted = indexed.map((x) => x.e);
  const on = sorted.filter((e) => pinned.includes(e.key)).sort((a, b) => pinned.indexOf(a.key) - pinned.indexOf(b.key));
  const all = [...on, ...sorted.filter((e) => !pinned.includes(e.key))];
  const q = fold(query.trim());
  return q ? all.filter((e) => fold(e.name).includes(q) || (e.artist ? fold(e.artist).includes(q) : false)) : all;
}

/**
 * Artists credited on a song or album, one by one: its `artists` list when the server
 * gives one, else the first name of `artist` with `artistId` (names joined with "&" are
 * kept whole: often one act). As the app (libraryModel.creditedArtists).
 */
export function creditedArtists(item: { artist?: string; artistId?: string; artists?: readonly { id: string; name: string }[] }): { id: string; name: string }[] {
  const listed = (item.artists ?? []).filter((a) => a.id && a.name);
  if (listed.length > 0) return listed;
  if (!item.artistId || !item.artist) return [];
  const first = item.artist.split('•')[0].trim();
  return first ? [{ id: item.artistId, name: first }] : [];
}

/** Albums of the library: the ones added to it, then those of liked songs, most liked first. */
export function collectAlbums(starred: readonly Album[], songs: readonly Song[]): Album[] {
  const seen = new Set(starred.map((a) => a.id));
  const counts = new Map<string, { album: Album; n: number; first: number }>();
  for (const s of songs) {
    if (!s.albumId || !s.album || seen.has(s.albumId)) continue;
    const hit = counts.get(s.albumId);
    if (hit) hit.n += 1;
    else counts.set(s.albumId, { album: { id: s.albumId, name: s.album, artist: s.artist, artistId: s.artistId, coverArt: s.coverArt }, n: 1, first: counts.size });
  }
  const rest = [...counts.values()].sort((a, b) => b.n - a.n || a.first - b.first);
  return [...starred, ...rest.map((r) => r.album)];
}

/**
 * Artists of the library: the ones added to it, then those of its albums and liked songs,
 * most present first. An online artist gets no cover (not every server knows theirs).
 */
export function collectArtists(starred: readonly Artist[], albums: readonly Album[], songs: readonly Song[]): Artist[] {
  const seen = new Set(starred.map((a) => a.id));
  const counts = new Map<string, { artist: Artist; n: number; first: number }>();
  for (const item of [...albums, ...songs]) {
    const cover = item.coverArt;
    for (const a of creditedArtists(item)) {
      if (seen.has(a.id)) continue;
      const own = a.id.startsWith('ext-') ? undefined : cover;
      const hit = counts.get(a.id);
      if (hit) {
        hit.n += 1;
        hit.artist.coverArt ??= own;
      } else counts.set(a.id, { artist: { id: a.id, name: a.name, coverArt: own }, n: 1, first: counts.size });
    }
  }
  const rest = [...counts.values()].sort((a, b) => b.n - a.n || a.first - b.first);
  return [...starred, ...rest.map((r) => r.artist)];
}

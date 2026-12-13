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

import type { CardItem } from '@musonic/core';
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

/**
 * @file searchModel.ts
 * @description Pure data side of the live search (R5.2): the scope filter
 *   (all, my library, online), the best result and the rows of the results
 *   list. No React, for the tests.
 * @author DoodzProg
 * @version 1.1.0
 * @license CC-BY-NC-4.0
 */
import type {SubsonicAlbum, SubsonicArtist, SubsonicSong} from '../../api/types';
import {isTypoOf} from '@musonic/core/search';
import {isOnlineId} from '../../services/onlineIds';

/** `podcasts`: the podcast directories instead of the music (ADR-023). */
export type SearchScope = 'all' | 'library' | 'online' | 'podcasts';

export type SearchResults = {
  artists: SubsonicArtist[];
  albums: SubsonicAlbum[];
  songs: SubsonicSong[];
};

export type BestResult =
  | {type: 'artist'; artist: SubsonicArtist}
  | {type: 'album'; album: SubsonicAlbum}
  | {type: 'song'; song: SubsonicSong};

/** Online catalogue items have `ext-` (OctoFiesta) or `dz-` (Musonic Server) ids. */
export function isOnline(id: string | number): boolean {
  return isOnlineId(id);
}

/** Only the results of the chosen scope. */
export function filterScope(results: SearchResults, scope: SearchScope): SearchResults {
  if (scope === 'all' || scope === 'podcasts') return results;
  const keep = (id: string | number) => (scope === 'online' ? isOnline(id) : !isOnline(id));
  return {
    artists: results.artists.filter(a => keep(a.id)),
    albums: results.albums.filter(a => keep(a.id)),
    songs: results.songs.filter(s => keep(s.id)),
  };
}

function plain(text: string | undefined): string {
  return (text ?? '').trim().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Whether two names are the same artist's, accents and case aside. */
export function sameName(a: string | undefined, b: string | undefined): boolean {
  return plain(a) === plain(b);
}

/**
 * The best result: an exact name match (artist, then album, then song), else a
 * name that starts with the query, else the first artist when the query is its
 * name with a typo ("stromea": Stromae), else the first song (the server ranks
 * them: "one more" -> One More Time), else the first artist or album.
 */
export function bestResult(results: SearchResults, query: string): BestResult | null {
  const q = plain(query);
  const candidates: BestResult[] = [
    ...results.artists.map(artist => ({type: 'artist' as const, artist})),
    ...results.albums.map(album => ({type: 'album' as const, album})),
    ...results.songs.map(song => ({type: 'song' as const, song})),
  ];
  if (candidates.length === 0) return null;
  const nameOf = (c: BestResult) => plain(c.type === 'artist' ? c.artist.name : c.type === 'album' ? c.album.name : c.song.title);
  return (
    candidates.find(c => nameOf(c) === q) ??
    candidates.find(c => q.length > 0 && nameOf(c).startsWith(q)) ??
    (results.artists[0] && isTypoOf(q, results.artists[0].name) ? {type: 'artist', artist: results.artists[0]} : undefined) ??
    (results.songs[0] ? {type: 'song', song: results.songs[0]} : undefined) ??
    candidates[0]
  );
}

/** The results without the best one (it is shown on its own above them). */
export function withoutBest(results: SearchResults, best: BestResult | null): SearchResults {
  if (!best) return results;
  return {
    artists: best.type === 'artist' ? results.artists.filter(a => a.id !== best.artist.id) : results.artists,
    albums: best.type === 'album' ? results.albums.filter(a => a.id !== best.album.id) : results.albums,
    songs: best.type === 'song' ? results.songs.filter(s => s.id !== best.song.id) : results.songs,
  };
}

/** What the results show: everything, or one kind in full (ADR-023 for podcasts). */
export type SearchFilter = 'all' | 'songs' | 'artists' | 'albums' | 'podcasts';

/** Songs shown right under the best result, before the shelves (the rest after them). */
export const TOP_SONGS = 4;

/** Songs added to the results, each one once (the list loads more as it scrolls). */
export function appendSongs(songs: readonly SubsonicSong[], more: readonly SubsonicSong[]): SubsonicSong[] {
  const seen = new Set(songs.map(s => String(s.id)));
  return [...songs, ...more.filter(s => !seen.has(String(s.id)) && seen.add(String(s.id)))];
}

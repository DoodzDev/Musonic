/**
 * @file search.ts
 * @description Search API endpoints. Returns Subsonic results immediately and
 *   enriches artist rows asynchronously with Deezer images (session-cached).
 *   The two operations are intentionally decoupled to keep search feel instant.
 * @author DoodzProg
 * @version 1.3.0
 * @license CC-BY-NC-4.0
 */
import {isArtistName} from '@musonic/core/tidy';
import {subsonicGet, getCoverArtUrl} from '../client';
import type {SubsonicSearchResult, SubsonicSong} from '../types';

// Session-scoped Deezer image cache — keyed by artist name. The 500 px picture (`picture_big`):
// enough for a bubble on a 3x screen, where the 1000 px one cost four times the decoding and memory.
const deezerCache = new Map<string, string | null>();

export async function getDeezerArtistImageCached(artistName: string): Promise<string | null> {
  if (!isArtistName(artistName)) return null;
  if (deezerCache.has(artistName)) return deezerCache.get(artistName)!;
  try {
    const res = await fetch(`https://api.deezer.com/search/artist?q=${encodeURIComponent(artistName)}`);
    const json = await res.json();
    const url: string | null = json.data?.[0]?.picture_big || json.data?.[0]?.picture_medium || null;
    deezerCache.set(artistName, url);
    return url;
  } catch {
    deezerCache.set(artistName, null);
    return null;
  }
}

/** Searches the server. Throws when it cannot be reached, so the screen can tell it from "no results". */
export async function search(query: string): Promise<SubsonicSearchResult> {
  const res = await subsonicGet<any>('search3.view', {
    query,
    // What the results page shows first (ADR-036 A): more songs load as the list scrolls.
    artistCount: 10,
    albumCount: 20,
    songCount: 30,
  });

  const searchData = res.searchResult3 || res.searchResult2 || res.searchResult || {};

  const seenArtists = new Set<string>();
  const artists = (searchData.artist || [])
    .filter((a: any) => {
      const id = String(a.id);
      if (seenArtists.has(id)) return false;
      seenArtists.add(id);
      return true;
    })
    .map((a: any) => ({
      ...a,
      artistImageUrl: a.coverArt ? getCoverArtUrl(a.coverArt, 300) : undefined,
    }));

  const seenAlbums = new Set<string>();
  const albums = (searchData.album || []).filter((a: any) => {
    const id = String(a.id);
    if (seenAlbums.has(id)) return false;
    seenAlbums.add(id);
    return true;
  });

  const seenSongs = new Set<string>();
  const songs = (searchData.song || []).filter((s: any) => {
    const id = String(s.id);
    if (seenSongs.has(id)) return false;
    seenSongs.add(id);
    return true;
  });

  return {artists, albums, songs};
}

/**
 * More songs for a search, after the `offset` first ones (the results list loads them as it
 * scrolls). Empty when there are no more.
 */
export async function searchMoreSongs(query: string, offset: number, count = 40): Promise<SubsonicSong[]> {
  const res = await subsonicGet<any>('search3.view', {query, artistCount: 0, albumCount: 0, songCount: count, songOffset: offset});
  const data = res.searchResult3 || res.searchResult2 || res.searchResult || {};
  return (data.song || []) as SubsonicSong[];
}

/**
 * An artist's top songs as Musonic Server ranks them (`getMusonicTopSongs`, ADR-036 B): the
 * online ranking, each song the library holds played from its copy; the library's most played
 * when the ranking did not answer (`ranked` false). `null` from a server without it.
 */
export async function getServerTopSongs(artist: string, count: number): Promise<{songs: SubsonicSong[]; ranked: boolean} | null> {
  try {
    const res = await subsonicGet<any>('getMusonicTopSongs.view', {artist, count});
    const top = res.musonicTopSongs;
    if (!top) return null;
    return {songs: top.song ?? [], ranked: !!top.ranked};
  } catch {
    return null;
  }
}

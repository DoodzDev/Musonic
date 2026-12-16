/**
 * @file useOnlineHome.ts
 * @description Online parts of the Home, as the app's: "For you" (albums found online from the
 *   artists played lately: their top songs' albums the library does not have) and "Artists to
 *   discover" (artists like the ones played, never these ones: the server's discover pick).
 *   Fetched once per seed and kept for the session; nothing without the network.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import type { Album, Artist, Shelf } from '@musonic/core';
import { useApp } from '../context/AppContext.tsx';
import { TTL_LONG, useCachedQuery } from './useCachedQuery.ts';

const SEED_ARTISTS = 4;
const TOP_SONGS = 8;
const FOR_YOU = 10;
const DISCOVER = 12;

/** Ids of the online catalog (not in the library). */
export const isOnlineId = (id: string | undefined) => !!id && (id.startsWith('dz-') || id.startsWith('ext-'));

export interface OnlineHome {
  forYou: Album[];
  discover: Artist[];
  /** Artists the "For you" albums come from (subtitle). */
  basedOn: string[];
}

export function useOnlineHome(shelves: readonly Shelf[] | null): OnlineHome | null {
  const { client } = useApp();
  const recent = shelves?.find((s) => s.id === 'recent');
  const names = [...new Set((recent?.items ?? []).flatMap((i) => (i.type === 'album' && i.album.artist ? [i.album.artist] : [])))].slice(0, SEED_ARTISTS);
  const online = typeof navigator === 'undefined' || navigator.onLine;
  const key = shelves && online && names.length ? `online-home:${names.join('|')}` : null;
  const query = useCachedQuery(key, TTL_LONG, async (): Promise<OnlineHome> => {
    const [tops, found] = await Promise.all([
      Promise.all(names.map((n) => client.getTopSongs(n, TOP_SONGS).catch(() => []))),
      client.getDiscover().catch(() => null),
    ]);
    const albums = new Map<string, Album>();
    for (const song of tops.flat()) {
      // An online album, not a single named after its song (the app keeps albums only).
      if (!song.albumId || !isOnlineId(song.albumId) || albums.has(song.albumId)) continue;
      if (!song.album || song.album === song.title) continue;
      albums.set(song.albumId, { id: song.albumId, name: song.album, artist: song.artist, artistId: song.artistId, coverArt: song.coverArt, year: song.year });
    }
    return { forYou: [...albums.values()].slice(0, FOR_YOU), discover: (found?.artists ?? []).slice(0, DISCOVER), basedOn: names.slice(0, 2) };
  });
  return query.status === 'ready' ? query.data : null;
}

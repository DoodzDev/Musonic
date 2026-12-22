/**
 * @file artistModel.ts
 * @description Artist page model: the popular songs (the online ranking, each song played
 *   from the library copy when there is one) and the releases (newest first, one per title,
 *   filtered by albums, singles or compilations).
 * @author DoodzProg
 * @version 1.1.0
 * @license CC-BY-NC-4.0
 */
import {deezerSongId, isOnlineId} from '../../services/onlineIds';
import type {DeezerTrack} from '../../api/deezer';
import type {SubsonicAlbum, SubsonicSong} from '../../api/types';

export type Releases = 'all' | 'albums' | 'singles' | 'compilations';

/** A popular track: from the server, or online (Deezer) when the artist is not on it. */
export type Popular = {song: SubsonicSong; online: boolean};

function deezerToSong(t: DeezerTrack): SubsonicSong {
  const id = deezerSongId(t.id);
  return {id, title: t.title, artist: t.artist.name, album: t.album.title, duration: t.duration, coverArt: id};
}

export const fold = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/**
 * Popular tracks from the online ranking: each one is the server copy when
 * the artist's albums hold a song with the same title, the online track
 * otherwise. Without a ranking, the artist's server songs.
 */
export function mergePopular(ranking: readonly DeezerTrack[], serverSongs: readonly SubsonicSong[]): Popular[] {
  if (ranking.length === 0) return serverSongs.map(song => ({song, online: isOnlineId(song.id)}));
  const byTitle = new Map<string, SubsonicSong>();
  for (const s of serverSongs) if (!byTitle.has(fold(s.title))) byTitle.set(fold(s.title), s);
  const out: Popular[] = [];
  const seen = new Set<string>();
  for (const t of ranking) {
    const local = byTitle.get(fold(t.title));
    const song = local ?? deezerToSong(t);
    if (seen.has(String(song.id))) continue;
    seen.add(String(song.id));
    out.push({song, online: isOnlineId(song.id)});
  }
  return out;
}

/** A compilation (its flag, or the online catalog's release type), for the Compilations filter. */
export function isCompilation(a: SubsonicAlbum): boolean {
  if ((a as {isCompilation?: boolean}).isCompilation) return true;
  return ((a as {releaseTypes?: string[]}).releaseTypes ?? []).some(t => ['compile', 'compilation'].includes(t.toLowerCase()));
}

/** A single or EP (from its release type, else from its size), for the Singles filter. */
export function isSingle(a: SubsonicAlbum): boolean {
  const types = ((a as {releaseTypes?: string[]}).releaseTypes ?? []).map(t => t.toLowerCase());
  if (types.length) return types.some(t => t === 'single' || t === 'ep');
  return (a.songCount ?? 99) <= 3;
}

/**
 * The artist's releases, newest first, each title once: the library copy wins over the
 * online one, then the edition with the most songs (deluxe, "La Suite"… stay apart).
 */
export function releases(albums: readonly SubsonicAlbum[], kind: Releases): SubsonicAlbum[] {
  const byTitle = new Map<string, SubsonicAlbum>();
  for (const a of albums) {
    const key = fold(a.name);
    const had = byTitle.get(key);
    const better = !had
      || (isOnlineId(had.id) && !isOnlineId(a.id))
      || (isOnlineId(had.id) === isOnlineId(a.id) && (a.songCount ?? 0) > (had.songCount ?? 0));
    if (better) byTitle.set(key, a);
  }
  const year = (a: SubsonicAlbum) => a.year ?? 0;
  return [...byTitle.values()]
    .filter(a => {
      if (kind === 'all') return true;
      if (isCompilation(a)) return kind === 'compilations';
      return kind === (isSingle(a) ? 'singles' : 'albums');
    })
    .sort((a, b) => year(b) - year(a));
}

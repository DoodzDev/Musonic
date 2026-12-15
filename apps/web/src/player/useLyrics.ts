/**
 * @file useLyrics.ts
 * @description Lyrics of a track: lrc.red when it has them word by word (karaoke),
 *   else the music server (embedded lyrics), then LRCLIB. Cached per track.
 * @author DoodzProg
 * @version 0.3.0
 * @license CC-BY-NC-4.0
 */

import { fetchLrclibLyrics, fetchLrcRedLyrics, LRC_RED_CLIENT, type Song, type StructuredLyrics } from '@musonic/core';
import { useApp } from '../context/AppContext.tsx';
import { isEpisode } from '../lib/podcasts.ts';
import { TTL_LONG, useCachedQuery, type QueryState } from '../hooks/useCachedQuery.ts';

export function useLyrics(song: Song | undefined): QueryState<StructuredLyrics | null> {
  const { client } = useApp();
  return useCachedQuery(song ? `lyrics:${song.id}` : null, TTL_LONG, async () => {
    const s = song!;
    // A podcast episode: its transcript (from the server) or nothing, never song lyrics.
    if (isEpisode(s.id)) return client.getLyrics({ id: s.id, artist: s.artist, title: s.title }).catch(() => null);
    // Word by word (lrc.red) first; a browser names itself with X-Client-ID (it cannot set a User-Agent).
    const [words, fromServer] = await Promise.all([
      fetchLrcRedLyrics({ title: s.title, artist: s.artist, duration: s.duration }, { 'X-Client-ID': LRC_RED_CLIENT }),
      client.getLyrics({ id: s.id, artist: s.artist, title: s.title }).catch(() => null),
    ]);
    if (words?.line.some((l) => l.words)) return words;
    if (fromServer?.synced) return fromServer;
    if (words) return words;
    if (fromServer) return fromServer;
    const found = await fetchLrclibLyrics({ artist: s.artist, title: s.title, duration: s.duration });
    // Several credited artists ("A • B"): LRCLIB usually knows the track under the main one.
    const main = s.artists?.[0]?.name;
    if (found || !main || main === s.artist) return found;
    return fetchLrclibLyrics({ artist: main, title: s.title, duration: s.duration });
  });
}

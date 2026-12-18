/**
 * @file recentPlays.ts
 * @description "Recently played" of the account (issue #18), as in the app: what was launched
 *   (album, playlist, liked songs, Magic Mix, artist, or a song alone), kept by Musonic Server
 *   so the phone and the web player show the same list. Other servers do not keep it: the
 *   home then shows their recently played albums only, as before.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import { useEffect, useSyncExternalStore } from 'react';
import { describePlay, pushPlay, type CardItem, type PlayedSource, type Playlist, type RecentPlay, type Song, type SubsonicClient } from '@musonic/core';

/** The account's list; `null` while unknown or when the server does not keep it. */
let plays: RecentPlay[] | null = null;
let keeps: boolean | undefined;
let loading: Promise<void> | null = null;
/** Client of the account the list belongs to: another account (a new client) starts empty. */
let owner: SubsonicClient | null = null;
const listeners = new Set<() => void>();

function own(client: SubsonicClient): void {
  if (owner === client) return;
  owner = client;
  keeps = undefined;
  loading = null;
  plays = null;
}

function set(next: RecentPlay[] | null): void {
  plays = next;
  for (const l of listeners) l();
}

/** What a queue source (`album:12`, `mix-Rock`, `liked`…) stands for in "Recently played". */
export function playedSource(sourceId: string | null, label?: string): PlayedSource {
  if (!sourceId || sourceId === 'search' || sourceId === 'recommendations') return { type: 'search' };
  if (sourceId === 'liked') return { type: 'liked' };
  if (sourceId === 'mymusic') return { type: 'library' };
  if (sourceId.startsWith('mix-')) return { type: 'mix', id: sourceId.slice(4), name: sourceId.slice(4) };
  if (sourceId.startsWith('mix:genre:')) return { type: 'mix', id: sourceId.slice(10), name: sourceId.slice(10) };
  const [type, ...rest] = sourceId.split(':');
  const id = rest.join(':');
  if (id && ['album', 'playlist', 'artist', 'radio', 'podcast'].includes(type)) return { type, id, name: label };
  return { type: 'search' };
}

/** A queue was started: on top of the list, and sent to the server. */
export function noteLaunch(client: SubsonicClient, sourceId: string | null, songs: readonly Song[], startIndex: number | undefined, label?: string): void {
  const startId = startIndex === undefined ? undefined : songs[startIndex]?.id;
  own(client);
  const play = describePlay(playedSource(sourceId, label), songs, startId, Date.now());
  if (!play || keeps === false) return;
  if (plays) set(pushPlay(plays, play, 50));
  client.addRecentPlay(play).catch(() => {});
}

function load(client: SubsonicClient): Promise<void> {
  own(client);
  loading ??= client
    .getRecentPlays()
    .then((list) => {
      if (owner !== client) return;
      keeps = list !== null;
      set(list);
    })
    .catch(() => {})
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** The account's list, asked again on each visit of the home; `null` when the server does not keep it. */
export function useRecentPlays(client: SubsonicClient): RecentPlay[] | null {
  useEffect(() => {
    void load(client);
  }, [client]);
  const list = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => plays,
  );
  return owner === client ? list : null;
}

/**
 * A card for a launch; `null` for what the web has no card for (the whole library). A playlist
 * the home already knows comes with its song count.
 */
export function recentCard(play: RecentPlay, likedCount: number, playlists: readonly Playlist[] = []): CardItem | null {
  switch (play.kind) {
    case 'album':
      return { type: 'album', album: { id: play.id, name: play.name, artist: play.artist, coverArt: play.coverArt } };
    case 'playlist': {
      const known = playlists.find((p) => p.id === play.id);
      // Song count unknown: the card says "Playlist" alone.
      return { type: 'playlist', playlist: known ?? { id: play.id, name: play.name, coverArt: play.coverArt, songCount: Number.NaN, duration: 0 } };
    }
    case 'liked':
      return { type: 'liked', count: likedCount };
    case 'artist':
      return { type: 'artist', artist: { id: play.id, name: play.name, coverArt: play.coverArt } };
    case 'song':
      return { type: 'song', song: { id: play.id, title: play.name, artist: play.artist, coverArt: play.coverArt } };
    case 'mix':
      return { type: 'mix', id: `mix-${play.id}`, genre: play.id, songs: [], covers: play.coverArt ? [play.coverArt] : [] };
    case 'library':
      return null;
  }
}

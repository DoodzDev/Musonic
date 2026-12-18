/**
 * @file recentPlays.ts
 * @description "Recently played" (ADR-010 C1, issue #18): what was launched lately, a track
 *   launched on its own as that track, otherwise the album, playlist, liked songs, library,
 *   Magic Mix or artist that was launched. Musonic Server keeps it per account
 *   (`getMusonicRecent`, `addMusonicRecent`) so every device shows the same list; each device
 *   also keeps its own copy, for offline use and for servers without it.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

export type RecentKind = 'album' | 'playlist' | 'liked' | 'library' | 'mix' | 'artist' | 'song';

export const RECENT_KINDS: readonly RecentKind[] = ['album', 'playlist', 'liked', 'library', 'mix', 'artist', 'song'];

export type RecentPlay = {
  kind: RecentKind;
  /** Album / playlist / artist / song id; the genre for a Magic Mix. */
  id: string;
  name: string;
  /** Artist line (album, song). */
  artist?: string;
  coverArt?: string;
  /** Milliseconds since 1970. */
  playedAt: number;
};

/** Launches kept on a device. */
export const RECENT_MAX = 20;

/** Track fields used to describe a play (a subset of a queue track). */
export type PlayedTrack = { id: string; title: string; artist?: string; album?: string; coverArt?: string };
export type PlayedSource = { type: string; id?: string; name?: string };

/**
 * What a play adds to the history, or null when it should not show (a radio, a podcast).
 * Search, recommendations and anything else: the track itself.
 */
export function describePlay(
  source: PlayedSource,
  tracks: readonly PlayedTrack[],
  startTrackId: string | undefined,
  now: number,
): RecentPlay | null {
  const start = (startTrackId && tracks.find((t) => String(t.id) === startTrackId)) || tracks[0];
  if (!start) return null;
  switch (source.type) {
    case 'album':
      return source.id ? { kind: 'album', id: source.id, name: source.name || start.album || '', artist: start.artist, coverArt: start.coverArt, playedAt: now } : null;
    case 'playlist':
      return source.id ? { kind: 'playlist', id: source.id, name: source.name || '', coverArt: start.coverArt, playedAt: now } : null;
    case 'liked':
      return { kind: 'liked', id: 'liked', name: '', playedAt: now };
    case 'library':
      return { kind: 'library', id: 'library', name: '', playedAt: now };
    case 'mix':
      return source.id ? { kind: 'mix', id: source.id, name: source.name || source.id, coverArt: start.coverArt, playedAt: now } : null;
    case 'artist':
      return source.id ? { kind: 'artist', id: source.id, name: source.name || start.artist || '', coverArt: start.coverArt, playedAt: now } : null;
    case 'radio':
    case 'podcast':
      // A radio starts on a song picked at random, an episode is not music: no place here.
      return null;
    default:
      return { kind: 'song', id: String(start.id), name: start.title, artist: start.artist, coverArt: start.coverArt, playedAt: now };
  }
}

const same = (a: RecentPlay, b: RecentPlay) => a.kind === b.kind && a.id === b.id;

/** Adds `play` on top, without duplicates (same kind and id), capped at `max`. */
export function pushPlay(list: readonly RecentPlay[], play: RecentPlay, max = RECENT_MAX): RecentPlay[] {
  return [play, ...list.filter((p) => !same(p, play))].slice(0, max);
}

/**
 * The server's list and this device's in one, newest first: one entry per kind and id, the
 * latest launch winning, its missing name, artist or cover taken from the other.
 */
export function mergePlays(local: readonly RecentPlay[], server: readonly RecentPlay[], max = RECENT_MAX): RecentPlay[] {
  const byKey = new Map<string, RecentPlay>();
  for (const p of [...server, ...local]) {
    const key = `${p.kind}\u0000${p.id}`;
    const known = byKey.get(key);
    if (!known) {
      byKey.set(key, p);
      continue;
    }
    const [late, early] = p.playedAt > known.playedAt ? [p, known] : [known, p];
    byKey.set(key, {
      ...late,
      name: late.name || early.name,
      artist: late.artist ?? early.artist,
      coverArt: late.coverArt ?? early.coverArt,
    });
  }
  return [...byKey.values()].sort((a, b) => b.playedAt - a.playedAt).slice(0, max);
}

/**
 * Launches of this device the server does not have yet (or has older): to send it, oldest
 * first so the server's order matches.
 */
export function playsToSend(local: readonly RecentPlay[], server: readonly RecentPlay[]): RecentPlay[] {
  return local
    .filter((p) => {
      const known = server.find((s) => same(s, p));
      return !known || known.playedAt < p.playedAt;
    })
    .sort((a, b) => a.playedAt - b.playedAt);
}

/** A play as the server sent it, or null when it is not one. */
export function parseRecentPlay(value: unknown): RecentPlay | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (typeof v.kind !== 'string' || !RECENT_KINDS.includes(v.kind as RecentKind)) return null;
  if (typeof v.id !== 'string' || !v.id || typeof v.playedAt !== 'number') return null;
  return {
    kind: v.kind as RecentKind,
    id: v.id,
    name: typeof v.name === 'string' ? v.name : '',
    artist: typeof v.artist === 'string' ? v.artist : undefined,
    coverArt: typeof v.coverArt === 'string' ? v.coverArt : undefined,
    playedAt: v.playedAt,
  };
}

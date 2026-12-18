/**
 * @file recent.ts
 * @description The account's "Recently played" kept by Musonic Server (`getMusonicRecent`,
 *   `addMusonicRecent`, issue #18).
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import {parseRecentPlay, type RecentPlay} from '@musonic/core/recent';
import {subsonicGet} from '../client';

/** The account's list, newest first; `null` from a server without it. Throws when unreachable. */
export async function getRecentPlays(): Promise<RecentPlay[] | null> {
  let res: any;
  try {
    res = await subsonicGet<any>('getMusonicRecent.view');
  } catch (e: any) {
    // A failed answer (route unknown to this server): no list; no answer at all: try later.
    if (e && typeof e.code === 'number') return null;
    throw e;
  }
  const list = res?.musonicRecent;
  if (!list) return null;
  return (Array.isArray(list.play) ? list.play : []).flatMap((p: unknown) => parseRecentPlay(p) ?? []);
}

/** A launch goes on top of the account's list. */
export async function addRecentPlay(play: RecentPlay): Promise<void> {
  await subsonicGet('addMusonicRecent.view', {
    kind: play.kind,
    id: play.id,
    name: play.name,
    artist: play.artist,
    coverArt: play.coverArt,
    playedAt: Math.round(play.playedAt),
  });
}

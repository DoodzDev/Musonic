/**
 * @file scrobbleQueue.ts
 * @description Plays waiting to be sent to the server (ISS-050). A play that
 *   counts is first saved on the phone, per account, with the time it was
 *   made, then sent with `scrobble.view` (several `id` and `time` in one
 *   request). Offline or on any network error the play stays saved and is
 *   sent once the server answers again (after a play, when the server comes
 *   back, at start). At most 500 plays are kept per account (oldest dropped);
 *   a queue is only ever sent with its own account's credentials.
 * @author DoodzProg
 * @version 1.1.0
 * @license CC-BY-NC-4.0
 */
import {storage} from '../store/storage';
import {useSettingsStore} from '../store/settingsStore';
import {SubsonicError, subsonicGet} from '../api/client';
import {localTimeZone} from '@musonic/core/stats';

/** One play: the track id and when it was made (ms since epoch). */
/** `tz`: the phone's zone when heard (ADR-038); absent for plays saved before 2.10. */
export type QueuedPlay = {id: string; time: number; tz?: string};

/** Sends plays to the server; rejects when they were not recorded. */
export type SendPlays = (plays: QueuedPlay[]) => Promise<void>;

export const MAX_QUEUED_PLAYS = 500;
const BATCH_SIZE = 50;
/** Subsonic « data not found »: the song is gone from the server, retrying cannot help. */
const NOT_FOUND = 70;

const keyOf = (account: string) => `scrobbleQueue:${account}`;

/** The plays waiting for this account, oldest first. */
export function queuedPlays(account: string): QueuedPlay[] {
  const raw = storage.getString(keyOf(account));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function save(account: string, plays: QueuedPlay[]): void {
  if (plays.length === 0) storage.delete(keyOf(account));
  else storage.set(keyOf(account), JSON.stringify(plays));
}

/** Saves a play for this account, keeping the last `MAX_QUEUED_PLAYS`. */
export function enqueuePlay(account: string, play: QueuedPlay): void {
  const plays = [...queuedPlays(account), play];
  save(account, plays.slice(-MAX_QUEUED_PLAYS));
}

/** Removes these entries (same id and time), keeping plays saved meanwhile. */
function remove(account: string, sent: QueuedPlay[]): void {
  const left = [...sent];
  const kept = queuedPlays(account).filter(p => {
    const i = left.findIndex(s => s.id === p.id && s.time === p.time);
    if (i === -1) return true;
    left.splice(i, 1);
    return false;
  });
  save(account, kept);
}

function isNotFound(e: unknown): boolean {
  return e instanceof SubsonicError && e.code === NOT_FOUND;
}

const flushing = new Set<string>();

/**
 * Sends this account's plays, by batches, oldest first. Each batch leaves the
 * phone only once the server recorded it; the first failure stops the flush
 * and keeps everything not sent. A batch refused because a song no longer
 * exists is sent again play by play, and only the missing songs are dropped.
 * `stillActive` is asked before each batch: once another account is active,
 * nothing more is sent. One flush per account at a time.
 */
export async function flushPlays(
  account: string,
  send: SendPlays,
  stillActive: () => boolean = () => true,
): Promise<void> {
  if (flushing.has(account)) return;
  flushing.add(account);
  try {
    // Bounded: a queue holds at most MAX_QUEUED_PLAYS, plus a few plays saved meanwhile.
    for (let round = 0; round < MAX_QUEUED_PLAYS / BATCH_SIZE + 2; round++) {
      const batch = queuedPlays(account).slice(0, BATCH_SIZE);
      if (batch.length === 0 || !stillActive()) return;
      try {
        await send(batch);
        remove(account, batch);
        console.log(`[scrobble] ${batch.length} play(s) sent`);
      } catch (e) {
        if (!isNotFound(e)) {
          console.log(`[scrobble] ${queuedPlays(account).length} play(s) kept for later`);
          return;
        }
        for (const play of batch) {
          if (!stillActive()) return;
          try {
            await send([play]);
          } catch (single) {
            if (!isNotFound(single)) return;
          }
          remove(account, [play]);
        }
      }
    }
  } finally {
    flushing.delete(account);
  }
}

/** One `scrobble.view` submission carrying every play and its time. */
const sendToServer: SendPlays = async plays => {
  await subsonicGet('scrobble.view', {
    id: plays.map(p => p.id),
    time: plays.map(p => p.time),
    // One per play, '' when unknown: the server pairs them with `id` and `time` by position.
    tz: plays.map(p => p.tz ?? ''),
    submission: true,
  });
};

const activeAccount = () => useSettingsStore.getState().activeServerId;

/** Sends the active account's waiting plays, if any (no error ever thrown). */
export function flushActivePlays(): Promise<void> {
  const account = activeAccount();
  if (!account) return Promise.resolve();
  return flushPlays(account, sendToServer, () => activeAccount() === account).catch(() => {});
}

/** A play counts: saved for the active account, then sent with the others waiting. */
export function recordPlay(id: string, time = Date.now()): void {
  const account = activeAccount();
  if (!account) return;
  enqueuePlay(account, {id, time, tz: localTimeZone()});
  flushActivePlays();
}

/**
 * @file stats.ts
 * @description The account's listening statistics and recaps kept by Musonic Server
 *   (`getMusonicStats`, `getMusonicRecaps`, ADR-038), counted in the phone's time zone.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import {localTimeZone, parseListeningStats, parseRecaps, type ListeningStats, type RecapEntry} from '@musonic/core/stats';
import {subsonicGet} from '../client';

/** A failed answer (route unknown to this server) gives `null`; no answer at all throws. */
async function ask(method: string, params: Record<string, string>): Promise<any | null> {
  try {
    return await subsonicGet<any>(method, params);
  } catch (e: any) {
    if (e && typeof e.code === 'number') return null;
    throw e;
  }
}

/** Statistics of `period` (`2026-11`, `2026`, `all`); `null` from a server without them. */
export async function getListeningStats(period: string): Promise<ListeningStats | null> {
  const res = await ask('getMusonicStats.view', {period, tz: localTimeZone()});
  return res ? parseListeningStats(res.musonicStats) : null;
}

/** Recaps ready, newest first; `null` from a server without them. */
export async function getRecaps(): Promise<RecapEntry[] | null> {
  const res = await ask('getMusonicRecaps.view', {tz: localTimeZone()});
  if (!res?.musonicRecaps) return null;
  return parseRecaps(res.musonicRecaps.recap ?? []);
}

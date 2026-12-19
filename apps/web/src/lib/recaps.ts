/**
 * @file recaps.ts
 * @description Listening statistics (ADR-038): whether the signed-in account's server offers
 *   them, the recaps ready, and those already opened in this browser (kept, so a recap is
 *   announced once). Everything belongs to one account, as in the app: switching accounts,
 *   or to a server without statistics, never shows another account's recaps.
 * @author DoodzProg
 * @version 1.1.0
 * @license CC-BY-NC-4.0
 */

import { useMemo } from 'react';
import { recapsOf, seenKey, type RecapEntry, type SubsonicClient } from '@musonic/core';
import { useApp } from '../context/AppContext.tsx';
import { pref } from '../player/prefs.ts';

type Known = { account: string | null; available: boolean | null; recaps: RecapEntry[] };

const isKnown = (v: unknown): v is Known =>
  typeof v === 'object' && v !== null && Array.isArray((v as Known).recaps) && typeof (v as Known).account === 'string';
const isList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Opened recaps kept at most, all accounts together. */
const SEEN_MAX = 120;

// New keys: the first version kept them without their account.
const recapState = pref<Known>('musonic.recaps.v2', { account: null, available: null, recaps: [] }, isKnown);
const recapsSeen = pref<string[]>('musonic.recapsSeen.v2', [], isList);

/** The account of a session: its server and user name. */
export const accountOf = (session: { baseUrl: string; username: string }) => `${session.baseUrl}|${session.username}`;

/** Asks the server again for `account`; unreachable: what is known of it stays. */
export async function refreshRecaps(client: SubsonicClient, account: string): Promise<void> {
  if (recapState.get().account !== account) recapState.set({ account, available: null, recaps: [] });
  try {
    const recaps = await client.getRecaps();
    recapState.set({ account, available: recaps !== null, recaps: recaps ?? [] });
  } catch {
    // Kept as it was.
  }
}

export function markRecapSeen(account: string, entry: RecapEntry): void {
  const key = seenKey(account, entry);
  const seen = recapsSeen.get();
  if (!seen.includes(key)) recapsSeen.set([key, ...seen].slice(0, SEEN_MAX));
}

/** The signed-in account's statistics state, and its account key. */
export function useAccountRecaps() {
  const { session } = useApp();
  const account = accountOf(session);
  const known = recapState.use();
  const seen = recapsSeen.use();
  return useMemo(() => ({ account, ...recapsOf({ ...known, seen }, account) }), [account, known, seen]);
}

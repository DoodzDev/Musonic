/**
 * @file recapStore.ts
 * @description Listening statistics (ADR-038): whether the active account's server offers
 *   them, the recaps ready, and those already opened on this phone (kept, so a recap is
 *   announced once). Everything belongs to one account: switching accounts, or to a server
 *   without statistics, never shows another account's recaps.
 * @author DoodzProg
 * @version 1.1.0
 * @license CC-BY-NC-4.0
 */
import {useMemo} from 'react';
import {create} from 'zustand';
import {persist, createJSONStorage} from 'zustand/middleware';
import {recapsOf, seenKey, type RecapEntry} from '@musonic/core/stats';
import {getRecaps} from '../api/endpoints/stats';
import {mmkvStorage} from './storage';
import {useSettingsStore} from './settingsStore';

/** Opened recaps kept at most, all accounts together. */
const SEEN_MAX = 120;

type RecapState = {
  /** The account `available` and `recaps` were asked for. */
  account: string | null;
  /** `null` until asked; false from a server without statistics. */
  available: boolean | null;
  recaps: RecapEntry[];
  /** Recaps opened on this phone, as `account|2026-11` (or `account|2026:soFar`). */
  seen: string[];
  refresh: () => Promise<void>;
  markSeen: (entry: RecapEntry) => void;
};

const activeAccount = () => useSettingsStore.getState().activeServerId;

export const useRecapStore = create<RecapState>()(
  persist(
    (set, get) => ({
      account: null,
      available: null,
      recaps: [],
      seen: [],
      refresh: async () => {
        const account = activeAccount();
        if (get().account !== account) set({account, available: null, recaps: []});
        try {
          const recaps = await getRecaps();
          // The account changed meanwhile: this answer is not its own.
          if (activeAccount() !== account) return;
          set({account, available: recaps !== null, recaps: recaps ?? []});
        } catch {
          // Unreachable: what is known stays.
        }
      },
      markSeen: entry => {
        const key = seenKey(activeAccount(), entry);
        if (get().seen.includes(key)) return;
        set(s => ({seen: [key, ...s.seen].slice(0, SEEN_MAX)}));
      },
    }),
    {
      name: 'musonic-recaps',
      storage: createJSONStorage(() => mmkvStorage),
      version: 2,
      partialize: s => ({seen: s.seen}),
      // Version 1 kept keys without their account: dropped (at worst, a recap announced again).
      migrate: () => ({seen: []}),
    },
  ),
);

/** The active account's statistics state, for components. */
export function useAccountRecaps() {
  const account = useSettingsStore(s => s.activeServerId);
  const owner = useRecapStore(s => s.account);
  const available = useRecapStore(s => s.available);
  const recaps = useRecapStore(s => s.recaps);
  const seen = useRecapStore(s => s.seen);
  return useMemo(
    () => recapsOf({account: owner, available, recaps, seen}, account),
    [account, owner, available, recaps, seen],
  );
}

export {recapKey, recapsOf, unseenRecap} from '@musonic/core/stats';

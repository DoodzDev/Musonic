/**
 * @file appUpdate.ts
 * @description A newer Musonic Web put online while this tab is open. Each build writes
 *   `version.json` beside the page; the tab reads it at start, every 30 minutes and when it comes
 *   back to the front, and offers to reload when it holds a newer version (the update bubble).
 *   The service worker never keeps `version.json`, and serves pages from the network first, so a
 *   reload gives the new version.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import { useSyncExternalStore } from 'react';
import { isNewerVersion } from '@musonic/core';

export const WEB_VERSION = __MUSONIC_WEB_VERSION__;
const EVERY_MS = 30 * 60 * 1000;
/** Coming back to the tab checks again, at most this often. */
const AT_MOST_MS = 5 * 60 * 1000;
/** "Later" hides a version this long. */
const SNOOZE_MS = 24 * 3600 * 1000;
const SNOOZE_KEY = 'musonic.update.snoozed';

export type WebUpdate = { phase: 'hidden' } | { phase: 'available'; version: string };

let state: WebUpdate = { phase: 'hidden' };
const listeners = new Set<() => void>();
function set(next: WebUpdate): void {
  state = next;
  for (const l of listeners) l();
}

export function useWebUpdate(): WebUpdate {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

function snoozed(version: string): boolean {
  try {
    const s = JSON.parse(localStorage.getItem(SNOOZE_KEY) ?? 'null') as { version: string; at: number } | null;
    return !!s && s.version === version && Date.now() - s.at < SNOOZE_MS;
  } catch {
    return false;
  }
}

let lastCheck = 0;

/** Reads the version put online; the bubble when it is newer than this tab's. */
export async function checkWebUpdate(): Promise<void> {
  lastCheck = Date.now();
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' });
    if (!res.ok) return;
    const { version } = (await res.json()) as { version?: string };
    if (version && isNewerVersion(version, WEB_VERSION) && !snoozed(version)) set({ phase: 'available', version });
  } catch {
    // Offline or no version.json (development server): try again later.
  }
}

/** "Later": the bubble goes, and this version is not offered again today. */
export function dismissWebUpdate(): void {
  if (state.phase === 'available') {
    localStorage.setItem(SNOOZE_KEY, JSON.stringify({ version: state.version, at: Date.now() }));
  }
  set({ phase: 'hidden' });
}

let started = false;

/** Starts the checks (once). */
export function watchWebUpdates(): void {
  if (started) return;
  started = true;
  void checkWebUpdate();
  setInterval(() => void checkWebUpdate(), EVERY_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastCheck > AT_MOST_MS) void checkWebUpdate();
  });
}

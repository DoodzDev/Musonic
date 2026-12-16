/**
 * @file pageTitle.ts
 * @description Title of the detail page on screen (album, playlist, artist…), shown in the
 *   phone's top bar once the page's own large title has scrolled away, as in the app.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import { useEffect, useSyncExternalStore } from 'react';

let value: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
function set(next: string | null): void {
  if (next === value) return;
  value = next;
  for (const l of listeners) l();
}

/** The title shown in the bar (null: none). */
export function usePageTitle(): string | null {
  return useSyncExternalStore(subscribe, () => value);
}

/** A page names itself for the bar while it is shown. */
export function useSetPageTitle(title: string | null | undefined): void {
  useEffect(() => {
    set(title ?? null);
    return () => set(null);
  }, [title]);
}

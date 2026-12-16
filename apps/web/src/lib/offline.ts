/**
 * @file offline.ts
 * @description Songs downloaded in this browser, as the app's downloads (AUD-021 A10): the audio
 *   and its cover go to the browser's storage under addresses of their own, which the service
 *   worker (public/sw.js) serves, seek included; the list of songs (their details, no credential)
 *   is kept in localStorage so it reads at once. The browser is asked to keep this storage
 *   (`navigator.storage.persist`), else it may clear it when the disk runs low: at start, songs
 *   whose file is gone are taken off the list (AUD-024), and the Downloads tab says when the
 *   storage is not kept.
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

import type { Song, SubsonicClient } from '@musonic/core';
import { useSyncExternalStore } from 'react';
import { pref, streamQuality } from '../player/prefs.ts';

const CACHE = 'musonic-offline';
const BASE = import.meta.env.BASE_URL;
const isSongs = (v: unknown): v is Song[] => Array.isArray(v) && v.every((s) => !!s && typeof s === 'object' && typeof (s as Song).id === 'string');

/** Downloaded songs, newest first. */
export const downloads = pref<Song[]>('musonic.downloads', [], isSongs);

/** Works only where a service worker can serve the files (https or localhost). */
export const offlineSupported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'caches' in window;

const audioPath = (id: string) => `${BASE}offline-audio/${encodeURIComponent(id)}`;
const coverPath = (id: string) => `${BASE}offline-cover/${encodeURIComponent(id)}`;

export function isDownloaded(id: string): boolean {
  return downloads.get().some((s) => s.id === id);
}

/** The address the player uses for a downloaded song (served by the service worker), or null. */
export function offlineAudioUrl(id: string): string | null {
  return offlineSupported && navigator.serviceWorker.controller && isDownloaded(id) ? audioPath(id) : null;
}

/** The kept cover of a downloaded song, or null. */
export function offlineCoverUrl(coverArt: string | undefined): string | null {
  if (!coverArt || !offlineSupported || !navigator.serviceWorker.controller) return null;
  return downloads.get().some((s) => (s.coverArt ?? s.id) === coverArt) ? coverPath(coverArt) : null;
}

/** A value of this visit only, that components follow. */
function store<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  };
  return {
    get: () => value,
    set(next: T) {
      value = next;
      for (const l of listeners) l();
    },
    use: () => useSyncExternalStore(subscribe, () => value),
  };
}

/** Songs being fetched right now (this visit only), for the menus. */
export const downloading = store<string[]>([]);

/** Songs whose file the browser cleared, found at start (this visit only). */
export const vanished = store(0);

/**
 * Downloads songs one after the other (the server is not flooded); those already kept are skipped.
 * Returns how many were added. Their details go in the list only once the file is kept.
 */
export async function downloadSongs(client: SubsonicClient, songs: Song[]): Promise<number> {
  if (!offlineSupported) return 0;
  void navigator.storage?.persist?.();
  const cache = await caches.open(CACHE);
  let added = 0;
  for (const song of songs) {
    if (isDownloaded(song.id) || downloading.get().includes(song.id)) continue;
    downloading.set([...downloading.get(), song.id]);
    try {
      const res = await fetch(client.streamUrl(song.id, streamQuality.get()));
      if (!res.ok) continue;
      const blob = await res.blob();
      await cache.put(audioPath(song.id), new Response(blob, { headers: { 'Content-Type': res.headers.get('Content-Type') || blob.type || 'audio/mpeg' } }));
      const cover = song.coverArt ?? song.id;
      if (!(await cache.match(coverPath(cover)))) {
        const art = await fetch(client.coverArtUrl(cover, 600)).catch(() => null);
        if (art?.ok) await cache.put(coverPath(cover), new Response(await art.blob(), { headers: { 'Content-Type': art.headers.get('Content-Type') || 'image/jpeg' } }));
      }
      downloads.set([song, ...downloads.get().filter((s) => s.id !== song.id)]);
      added++;
    } catch {
      // Network lost: what is kept stays kept, the rest can be asked again.
    } finally {
      downloading.set(downloading.get().filter((id) => id !== song.id));
    }
  }
  return added;
}

/** Forgets downloaded songs and their files (a cover stays while another kept song uses it). */
export async function removeDownloads(ids: string[]): Promise<void> {
  const cache = await caches.open(CACHE);
  const gone = downloads.get().filter((s) => ids.includes(s.id));
  const kept = downloads.get().filter((s) => !ids.includes(s.id));
  downloads.set(kept);
  for (const s of gone) {
    await cache.delete(audioPath(s.id));
    const cover = s.coverArt ?? s.id;
    if (!kept.some((k) => (k.coverArt ?? k.id) === cover)) await cache.delete(coverPath(cover));
  }
}

/**
 * Takes off the list the songs whose file the browser cleared (its storage was not kept and the
 * disk ran low): else they look downloaded and do not play without a network. Run at start.
 */
export async function forgetVanished(): Promise<void> {
  const list = downloads.get();
  if (!offlineSupported || !list.length) return;
  const cache = await caches.open(CACHE);
  const gone: string[] = [];
  for (const s of list) if (!(await cache.match(audioPath(s.id)))) gone.push(s.id);
  if (!gone.length) return;
  await removeDownloads(gone);
  vanished.set(gone.length);
}

/** Whether the browser promised to keep this site's storage; null when it cannot tell. */
export async function storageKept(): Promise<boolean | null> {
  return (await navigator.storage?.persisted?.()) ?? null;
}

/** Space used by the browser for this site, and what it may use. */
export async function storageUse(): Promise<{ used: number; quota: number } | null> {
  const e = await navigator.storage?.estimate?.();
  return e ? { used: e.usage ?? 0, quota: e.quota ?? 0 } : null;
}

/** Starts the service worker (built app only: in development Vite serves fresh files). */
export function registerServiceWorker(): void {
  if (!offlineSupported || !import.meta.env.PROD) return;
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE });
  });
}

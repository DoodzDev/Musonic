/**
 * @file prefs.ts
 * @description Playback and display preferences of the web client, the app's settings one for
 *   one, remembered in the browser: Magic shuffle (third position of the shuffle button), always
 *   go back to the previous track, progress style (classic bar or waveform), streaming quality
 *   (one choice: a browser cannot tell Wi-Fi from mobile data) and the start tab. Autoplay lives
 *   with the playback modes (usePlaybackEngine).
 * @author DoodzProg
 * @version 1.0.1
 * @license CC-BY-NC-4.0
 */

import { useSyncExternalStore } from 'react';
import type { VolumeMode } from '@musonic/core';

export type StreamQuality = 0 | 320 | 192 | 128;
export type StartTab = 'home' | 'search' | 'library';

interface Pref<T> {
  get(): T;
  set(value: T): void;
  use(): T;
}

export function pref<T>(key: string, fallback: T, valid: (v: unknown) => v is T): Pref<T> {
  const listeners = new Set<() => void>();
  let value: T = fallback;
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (valid(saved)) value = saved;
  } catch {
    // Default value.
  }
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
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // For this visit only.
      }
      for (const l of listeners) l();
    },
    use: () => useSyncExternalStore(subscribe, () => value),
  };
}

const isBool = (v: unknown): v is boolean => typeof v === 'boolean';

/** On by default, as in the app. */
export const magicShuffle = pref('musonic.magicShuffle', true, isBool);
export const alwaysPrevious = pref('musonic.alwaysPrevious', false, isBool);
export const waveform = pref('musonic.waveform', false, isBool);
export const streamQuality = pref<StreamQuality>('musonic.streamQuality', 0, (v): v is StreamQuality => v === 0 || v === 320 || v === 192 || v === 128);
/** Every song (or album) equally loud; off by default, as in the app. */
export const volumeMode = pref<VolumeMode>('musonic.volumeMode', 'off', (v): v is VolumeMode => v === 'off' || v === 'track' || v === 'album');
export const startTab = pref<StartTab>('musonic.startTab', 'home', (v): v is StartTab => v === 'home' || v === 'search' || v === 'library');

/** iPhone and iPad: only the buttons of the device set the volume, a page cannot. */
export function volumeIsLocked(): boolean {
  const el = document.createElement('audio');
  el.volume = 0.5;
  return el.volume !== 0.5;
}

export const START_PATHS: Record<StartTab, string> = { home: '/', search: '/search', library: '/library' };

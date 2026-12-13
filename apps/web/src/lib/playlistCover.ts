/**
 * @file playlistCover.ts
 * @description A playlist's own cover, chosen in this browser (as the app keeps
 *   the one chosen on the phone): an image the person picks, shrunk to 600 px and
 *   kept in localStorage. Subsonic has no field for it, so it stays on this device.
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

import { useSyncExternalStore } from 'react';

const PREFIX = 'musonic.cover.playlist.';
const EVENT = 'musonic:playlist-cover';
/** Largest side kept: the playlist page shows it at 208 px, 600 is sharp on any screen. */
const SIDE = 600;

export function playlistCover(id: string): string | null {
  try {
    return localStorage.getItem(PREFIX + id);
  } catch {
    return null;
  }
}

function changed(): void {
  window.dispatchEvent(new Event(EVENT));
}

export function resetPlaylistCover(id: string): void {
  localStorage.removeItem(PREFIX + id);
  changed();
}

/** Shrinks the image to a square JPEG (centre crop, as a cover) and keeps it. False: unreadable or too big to keep. */
export async function setPlaylistCover(id: string, file: File): Promise<boolean> {
  try {
    const bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const out = Math.min(SIDE, side);
    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, out, out);
    bitmap.close();
    localStorage.setItem(PREFIX + id, canvas.toDataURL('image/jpeg', 0.85));
    changed();
    return true;
  } catch {
    return false;
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/** The cover chosen in this browser for a playlist, if any; follows its changes. */
export function usePlaylistCover(id: string | undefined): string | null {
  return useSyncExternalStore(subscribe, () => (id ? playlistCover(id) : null));
}

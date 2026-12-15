/**
 * @file quality.ts
 * @description Short label of a song's format, as the app's badge: `FLAC`, `MP3 320`, `AAC 256`.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import type { Song } from '@musonic/core';

/** Lossless formats: the format alone says it all. */
const LOSSLESS = new Set(['flac', 'alac', 'wav', 'aif', 'aiff', 'ape', 'wv', 'dsf', 'dff']);
/** `m4a` holds AAC (lossy) or ALAC (lossless): ALAC runs far above this bit rate. */
const ALAC_MIN_KBPS = 500;

/** The app's quality label of a song ("MP3 320", "FLAC", "AAC 256"), or null when the server does not say. */
export function qualityLabel(song: Pick<Song, 'suffix' | 'bitRate'>): string | null {
  const suffix = song.suffix?.trim().toLowerCase();
  // The online proxy marks its tracks `remote`: no real format to show.
  if (!suffix || suffix === 'remote') return null;
  const kbps = song.bitRate && song.bitRate > 0 ? Math.round(song.bitRate) : undefined;
  if (LOSSLESS.has(suffix)) return suffix.toUpperCase();
  if (suffix === 'm4a') {
    if (kbps && kbps >= ALAC_MIN_KBPS) return 'ALAC';
    return kbps ? `AAC ${kbps}` : 'AAC';
  }
  return kbps ? `${suffix.toUpperCase()} ${kbps}` : suffix.toUpperCase();
}

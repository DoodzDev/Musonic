/**
 * @file avatar.ts
 * @description The account's avatar (ADR-039, issue #22): one or two letters or a musical
 *   motif on one of six colours, kept by Musonic Server (`PUT /v1/me/avatar`). The server
 *   checks names only; the shades and the pictograms are here, so the app and the web
 *   player draw the same avatar. No avatar saved: the initial of the name on orange.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import type { Avatar } from '../server/generated/Avatar.ts';

export type { Avatar };

export type AvatarColor = 'orange' | 'blue' | 'green' | 'pink' | 'yellow' | 'grey';
export type AvatarMotif = 'note' | 'vinyl' | 'headphones' | 'wave' | 'hat';

/** Each colour: its ground and the text drawn on it (contrast 4.5:1 or more). */
export const AVATAR_COLORS: Record<AvatarColor, { background: string; foreground: string }> = {
  orange: { background: '#FF6B35', foreground: '#1A0A04' },
  blue: { background: '#5B6CFF', foreground: '#FFFFFF' },
  green: { background: '#30D158', foreground: '#04210D' },
  pink: { background: '#FF5C8A', foreground: '#2A0512' },
  yellow: { background: '#FFD60A', foreground: '#2A2200' },
  grey: { background: '#636366', foreground: '#FFFFFF' },
};

export const AVATAR_COLOR_NAMES = Object.keys(AVATAR_COLORS) as AvatarColor[];

/**
 * The motifs, as stroke paths on a 24 × 24 grid (stroke width 2, round caps and joins, no
 * fill): the same drawing in react-native-svg and in the browser.
 */
export const AVATAR_MOTIFS: Record<AvatarMotif, string[]> = {
  note: ['M9 18V5l12-2v13', 'M3 18a3 3 0 1 0 6 0a3 3 0 1 0-6 0', 'M15 16a3 3 0 1 0 6 0a3 3 0 1 0-6 0'],
  vinyl: ['M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0', 'M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0', 'M12 5a7 7 0 0 1 7 7'],
  headphones: ['M3 18v-6a9 9 0 0 1 18 0v6', 'M4.5 14h1A1.5 1.5 0 0 1 7 15.5v4A1.5 1.5 0 0 1 5.5 21h-1A1.5 1.5 0 0 1 3 19.5v-4A1.5 1.5 0 0 1 4.5 14z', 'M18.5 14h1a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-1a1.5 1.5 0 0 1-1.5-1.5v-4a1.5 1.5 0 0 1 1.5-1.5z'],
  wave: ['M3 10v4', 'M7 6v12', 'M11 3v18', 'M15 8v8', 'M19 5v14'],
  hat: ['M2 16c3 2 17 2 20 0', 'M6 15.5l1.5-8c.3-1.5 2-2 3-1l1.5 1 1.5-1c1-1 2.7-.5 3 1l1.5 8'],
};

export const AVATAR_MOTIF_NAMES = Object.keys(AVATAR_MOTIFS) as AvatarMotif[];

/** The initial of a name, upper case ("?" for an empty one). */
export function initialOf(name: string): string {
  const first = [...name.trim()][0];
  return first ? first.toUpperCase() : '?';
}

/** What to draw: the saved avatar, or the default one for `name`. */
export interface AvatarLook {
  letter: string;
  background: string;
  foreground: string;
  /** Stroke paths of the motif; none: draw `letter`. */
  motif: string[] | null;
}

/** The look of an avatar; an unknown colour or motif (from a newer server) falls back. */
export function avatarLook(avatar: Avatar | null | undefined, name: string): AvatarLook {
  const color = AVATAR_COLORS[(avatar?.color ?? 'orange') as AvatarColor] ?? AVATAR_COLORS.orange;
  const motif =
    avatar?.kind === 'motif' && avatar.motif ? AVATAR_MOTIFS[avatar.motif as AvatarMotif] ?? null : null;
  return {
    letter: avatar?.letter || initialOf(name),
    background: color.background,
    foreground: color.foreground,
    motif,
  };
}

/** The letters a person typed, as the server will keep them: two letters or digits at most, upper case. */
export function cleanLetters(text: string): string {
  return [...text.toUpperCase()].filter((c) => /[\p{L}\p{N}]/u.test(c)).slice(0, 2).join('');
}

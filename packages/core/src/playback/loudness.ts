/**
 * @file loudness.ts
 * @description Volume normalization (issue #27), shared by the clients: how much to turn a
 *   song down so that every song sounds equally loud, from its ReplayGain values (OpenSubsonic
 *   `replayGain`). Songs are only turned down, never up: a player cannot go over full volume,
 *   and turning up would distort the loudest passages.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

/** Off, every song at the same level, or every album (its quiet songs stay quieter). */
export type VolumeMode = 'off' | 'track' | 'album';

/** OpenSubsonic `replayGain`: gains in dB towards -18 LUFS, peaks where 1 is full scale. */
export interface ReplayGain {
  trackGain?: number;
  trackPeak?: number;
  albumGain?: number;
  albumPeak?: number;
}

/** From ReplayGain's level (-18 LUFS) to the one of streaming services (-14 LUFS), in dB. */
export const TARGET_DB = 4;

/** A song whose loudness is unknown (an online one) is taken for a usual modern master, in dB. */
export const UNKNOWN_GAIN = -8;

/**
 * Volume to play a song at, from 0 to 1. The native Android player applies the same rule
 * (`MusonicLoudness.kt`): keep them in step.
 */
export function volumeFactor(mode: VolumeMode, gain: ReplayGain | undefined): number {
  if (mode === 'off') return 1;
  const known = mode === 'album' ? (gain?.albumGain ?? gain?.trackGain) : gain?.trackGain;
  const db = (typeof known === 'number' && Number.isFinite(known) ? known : UNKNOWN_GAIN) + TARGET_DB;
  return db >= 0 ? 1 : 10 ** (db / 20);
}

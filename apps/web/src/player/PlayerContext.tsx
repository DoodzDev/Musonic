/**
 * @file PlayerContext.tsx
 * @description Playback engine shared by the pages (what to play), the player
 *   bar (how to play it) and the queue panel. The queue follows the same rules
 *   as the mobile app (`@musonic/core/playback`, ADR-009).
 * @author DoodzProg
 * @version 0.4.0
 * @license CC-BY-NC-4.0
 */

import { createContext, useContext } from 'react';
import type { Song } from '@musonic/core';
import type { Modes, QueueState, QueueTrack } from '@musonic/core/playback';

export type SidePanel = 'queue' | 'lyrics' | null;

/** A song in the queue: each entry has its own id (the same song may be queued twice). */
export type WebTrack = Song & QueueTrack;

export interface PlayerContextValue {
  queue: QueueState<WebTrack>;
  modes: Modes;
  /** Identifies what is playing, e.g. `playlist:42`, to highlight it in the UI. */
  sourceId: string | null;
  current: WebTrack | undefined;
  /** Something comes after the current track (or repeat all loops back). */
  hasNext: boolean;
  /** True while audio is actually playing (drives the equalizers). */
  playing: boolean;
  setPlaying: (playing: boolean) => void;
  /** Starts a list: `startIndex` = the track clicked; none = the Play button (shuffle picks the first). */
  /** `label`: the playlist's name, for "Recently played". */
  playSongs: (songs: Song[], startIndex: number | undefined, sourceId: string | null, label?: string) => void;
  /**
   * Starts the radio of a song, an artist or an album (`seed`: the song, played first); it refills
   * as it plays. `false`: nothing to play.
   */
  startRadio: (seedId: string, seed?: Song) => Promise<boolean>;
  next: () => void;
  /** Returns true when the current track must restart instead (after 3 s, or nothing before). */
  previous: (positionSeconds: number) => boolean;
  /** End of the track: returns true when it must replay (repeat one). */
  trackEnded: () => boolean;
  /** Plays an entry of the queue; the tracks before it are skipped. */
  jumpTo: (entryKey: string) => void;
  addToQueue: (song: Song) => void;
  playNext: (song: Song) => void;
  remove: (entryKey: string) => void;
  /** Removes several entries to come (the queue's selection). */
  removeMany: (entryKeys: string[]) => void;
  /** "Play next" on the queue's selection: they head "added by you", in queue order. */
  moveToTop: (entryKeys: string[]) => void;
  /** Drag and drop in the queue: puts the entry just before (or after) the target entry, in the target's zone. */
  move: (entryKey: string, targetKey: string, after: boolean) => void;
  clearQueue: () => void;
  /** Undo of the last "Clear". */
  undoClear: () => void;
  cycleShuffle: () => void;
  /** Autoplay (similar songs after the queue): on or off, as the app's setting. */
  autoplay: boolean;
  setAutoplay: (on: boolean) => void;
  cycleRepeat: () => void;
  /** What the right-hand panel shows. */
  panel: SidePanel;
  setPanel: (panel: SidePanel) => void;
  /** Opens `panel`, or closes it when it is already shown. */
  togglePanel: (panel: Exclude<SidePanel, null>) => void;
  /** Empties everything (logout, account change). */
  reset: () => void;
}

export const PlayerContext = createContext<PlayerContextValue | null>(null);

export function usePlayer(): PlayerContextValue {
  const value = useContext(PlayerContext);
  if (!value) throw new Error('usePlayer must be used inside PlayerContext');
  return value;
}

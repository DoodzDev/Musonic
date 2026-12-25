/**
 * @file recentPlaysStore.ts
 * @description What was played lately, for the Home "Recently played" shelf
 *   (ADR-010 C1): a track launched on its own shows as that track, otherwise
 *   the album, playlist, liked songs, Magic Mix or artist that was launched.
 *   Kept on the device (names and ids only, never a URL), newest first; Musonic
 *   Server keeps the account's list too (issue #18, services/home/recentPlaysSync).
 * @author DoodzProg
 * @version 1.1.0
 * @license CC-BY-NC-4.0
 */
import {create} from 'zustand';
import {persist, createJSONStorage} from 'zustand/middleware';
import {pushPlay, type RecentPlay} from '@musonic/core/recent';
import {mmkvStorage} from './storage';

export {describePlay, pushPlay, mergePlays, playsToSend} from '@musonic/core/recent';
export type {RecentKind, RecentPlay, PlayedTrack, PlayedSource} from '@musonic/core/recent';

type RecentPlaysState = {
  plays: RecentPlay[];
  /** Server id the list belongs to: another account's launches are never sent to this one. */
  account?: string;
  /** Whose list `plays` is: address and user name (a server id changes at each sign-in). */
  owner?: string;
  /** The lists of the other accounts of this device, by `owner`. */
  others: Record<string, RecentPlay[]>;
  record: (play: RecentPlay | null) => void;
  /** The account in use changed: its own list comes back, the other's is put aside. */
  switchTo: (owner: string, serverId: string) => void;
};

export const useRecentPlaysStore = create<RecentPlaysState>()(
  persist(
    set => ({
      plays: [],
      others: {},
      record: play => {
        if (play) set(s => ({plays: pushPlay(s.plays, play)}));
      },
      switchTo: (owner, serverId) =>
        set(s => {
          if (s.owner === owner) return s;
          // First run with this version: the list is this account's, unless it was synced for another.
          if (s.owner === undefined) return s.account === undefined || s.account === serverId ? {owner} : {owner, plays: [], account: undefined};
          const {[owner]: own = [], ...rest} = s.others;
          return {owner, plays: own, others: {...rest, [s.owner]: s.plays}, account: undefined};
        }),
    }),
    {
      name: 'musonic-recent-plays',
      storage: createJSONStorage(() => mmkvStorage),
      version: 1,
      partialize: s => ({plays: s.plays, account: s.account, owner: s.owner, others: s.others}),
    },
  ),
);

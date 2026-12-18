/**
 * @file recentPlaysSync.ts
 * @description "Recently played" shared by the account's devices (issue #18): each launch is
 *   sent to Musonic Server; on the Home screen and when the server answers again, the
 *   server's list and this device's are merged, and the launches the server missed (made
 *   offline, or before it kept them) are sent. Other servers: this device's list only.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import {mergePlays, playsToSend, type RecentPlay} from '@musonic/core/recent';
import {addRecentPlay, getRecentPlays} from '../../api/endpoints/recent';
import {useRecentPlaysStore} from '../../store/recentPlaysStore';
import {useSettingsStore} from '../../store/settingsStore';
import {isMusonicServer} from '../onlineIds';

let syncing: Promise<void> | null = null;

function activeAccount(): string | null {
  const s = useSettingsStore.getState();
  return s.isOfflineMode ? null : s.activeServerId;
}

/** A launch made here: sent at once; if it fails, the next sync sends it. */
export function sendRecentPlay(play: RecentPlay | null): void {
  if (!play || !activeAccount() || !isMusonicServer()) return;
  addRecentPlay(play).catch(() => {});
}

/** Merges the server's list with this device's. Never throws. */
export function syncRecentPlays(): Promise<void> {
  if (!syncing) syncing = run().finally(() => (syncing = null));
  return syncing;
}

async function run(): Promise<void> {
  const account = activeAccount();
  if (!account || !isMusonicServer()) return;
  try {
    const server = await getRecentPlays();
    if (!server || activeAccount() !== account) return;
    const mine = () => {
      const s = useRecentPlaysStore.getState();
      // Kept before the account was known (first sync after the update): this device's own.
      return s.account === undefined || s.account === account ? s.plays : [];
    };
    for (const play of playsToSend(mine(), server)) await addRecentPlay(play);
    useRecentPlaysStore.setState(s => ({
      plays: mergePlays(s.account === undefined || s.account === account ? s.plays : [], server),
      account,
    }));
  } catch {
    // Unreachable: the next sync does it.
  }
}

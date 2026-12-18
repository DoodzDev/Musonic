/**
 * @file connectivityService.ts
 * @description Background polling service that pings the active Subsonic server
 *   every 10 s (every minute in the background while it answers) and updates
 *   networkStore.isOffline. Used by ConnectivityMonitor
 *   and the Home screen auto-recovery logic. `checkNow` runs a check at once.
 *   `isServerReachable` is the playback engine's check after a stream network
 *   error: it also works while the loop is stopped (no screen: the car started
 *   the player alone). A server that answers but refuses the account sends it
 *   back to sign in (ADR-021) instead of switching to offline mode. When the
 *   phone gets its network back, the server is asked at once, then every
 *   1.5 s for a while (ISS-062). Plays saved while the server was away are
 *   sent as soon as it answers again (ISS-050).
 * @author DoodzProg
 * @version 1.10.0
 * @license CC-BY-NC-4.0
 */
import {AppState, type NativeEventSubscription} from 'react-native';
import {getActiveServer, pingServer, PingError, reportAuthProblem} from '../api/client';
import {useNetworkStore} from '../store/networkStore';
import {useDownloadStore} from '../store/downloadStore';
import {syncPlaylistCovers} from './offlinePlaylistCovers';
import {useSettingsStore} from '../store/settingsStore';
import {checkShortIds} from './shortIds/live';
import {setMusonicServer} from './onlineIds';
import {markOnlineIdsPending} from './onlineIdsMigration';
import {onPhoneNetworkBack} from './network';
import {flushActivePlays} from './scrobbleQueue';
import {syncRecentPlays} from './home/recentPlaysSync';

// ─── Utils ────────────────────────────────────────────────────────────────────

export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('connectivity_timeout')), ms),
    ),
  ]);
}

// ─── Ping loop ────────────────────────────────────────────────────────────────

const INTERVAL_NORMAL_MS = 10_000;
const INTERVAL_DEGRADED_MS = 5_000;
/**
 * Server answering and no screen shown (playback with the screen off, Android Auto): one
 * check a minute instead of six (AUD-018b M07, battery: each one wakes the radio). Failing
 * checks keep the quick pace, so the car still leaves offline mode soon after a tunnel.
 */
const INTERVAL_BACKGROUND_MS = 60_000;
const PING_TIMEOUT_MS = 5_000;
// Consecutive failed pings before switching to offline mode: a single slow
// request must not take the whole app offline (ISS-032).
const FAILURES_BEFORE_OFFLINE = 3;
// Once the phone has a network again, the server often needs a few seconds more (DNS, VPN,
// first connection): it is asked at this shorter interval instead of waiting for the next
// 5-second tick, which left Next silent for about 20 s after a cut (ISS-062).
const INTERVAL_FAST_MS = 1_500;
const FAST_CHECKS = 8;

let timerId: ReturnType<typeof setTimeout> | null = null;
let active = false;
let consecutiveFailures = 0;
/** Result of the previous ping: the first success after a failure (or at start) triggers the cover backfill. */
let lastPingOk = false;
let appStateSub: NativeEventSubscription | null = null;
/** Checks left at the short interval after the phone got its network back. */
let fastChecks = 0;
let stopNetworkBack: (() => void) | null = null;

/** One server check; true when the server answered. */
async function tick(): Promise<boolean> {
  if (!active) return false;
  const server = getActiveServer();
  if (!server) {
    schedule(INTERVAL_DEGRADED_MS);
    return false;
  }
  const startedAt = Date.now();
  try {
    const {musonic} = await withTimeout(pingServer(server), PING_TIMEOUT_MS);
    setMusonicServer(musonic);
    if (musonic) markOnlineIdsPending();
    if (consecutiveFailures > 0) {
      console.log(`[connectivity] ping ok after ${consecutiveFailures} failure(s), ${Date.now() - startedAt} ms`);
    }
    consecutiveFailures = 0;
    fastChecks = 0;
    useNetworkStore.getState().setServerReachable(true);
    if (!lastPingOk) {
      lastPingOk = true;
      // Short ids first (ADR-026): the covers are saved under the ids. Then covers of tracks
      // downloaded offline or before ISS-034, and of the playlists holding downloaded tracks
      // (runs in the background).
      checkShortIds(musonic)
        .then(() => useDownloadStore.getState().backfillCovers())
        .then(syncPlaylistCovers);
      // Plays made while the server was away (ISS-050), and "Recently played" (#18).
      flushActivePlays();
      syncRecentPlays().catch(() => {});
    }
    const s = useSettingsStore.getState();
    if (s.isOfflineMode && s.autoOnlineMode) {
      console.log('[connectivity] back online');
      s.setOfflineMode(false);
    }
    schedule(AppState.currentState === 'active' ? INTERVAL_NORMAL_MS : INTERVAL_BACKGROUND_MS);
    return true;
  } catch (e) {
    // The server answered and refused the account (key revoked, suspended, password changed):
    // not a network problem, so not offline mode — the setup screen says why.
    if (e instanceof PingError && e.status === undefined && (e.kind === 'auth' || e.kind === 'revoked' || e.kind === 'suspended')) {
      consecutiveFailures = 0;
      useNetworkStore.getState().setServerReachable(true);
      reportAuthProblem(e.kind === 'auth' ? 'credentials' : e.kind);
      schedule(INTERVAL_DEGRADED_MS);
      return false;
    }
    consecutiveFailures++;
    lastPingOk = false;
    // No URL in the log: it carries the account credentials.
    const reason = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    // A log, not a warning: being offline is expected, and the dev warning banner covered
    // the Dock (tapping it crashed Hermes in debug builds, ISS-036).
    console.log(`[connectivity] ping failed #${consecutiveFailures} after ${Date.now() - startedAt} ms (${reason})`);
    useNetworkStore.getState().setServerReachable(false);
    const s = useSettingsStore.getState();
    if (!s.isOfflineMode && consecutiveFailures >= FAILURES_BEFORE_OFFLINE) {
      console.log('[connectivity] switching to offline mode');
      s.setOfflineMode(true);
    }
    if (fastChecks > 0) {
      fastChecks--;
      schedule(INTERVAL_FAST_MS);
    } else {
      schedule(INTERVAL_DEGRADED_MS);
    }
    return false;
  }
}

function schedule(ms: number) {
  if (timerId) clearTimeout(timerId);
  if (!active) return;
  timerId = setTimeout(tick, ms);
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function start(): () => void {
  active = true;
  consecutiveFailures = 0;
  lastPingOk = false;
  // Back on screen after a slow background pace: check at once.
  appStateSub?.remove();
  appStateSub = AppState.addEventListener('change', next => {
    if (next === 'active' && active) checkNow();
  });
  fastChecks = 0;
  stopNetworkBack?.();
  stopNetworkBack = onPhoneNetworkBack(() => {
    if (!active) return;
    fastChecks = FAST_CHECKS;
    checkNow();
  });
  tick();
  return stop;
}

/** Checks the server now instead of waiting for the next tick. */
export function checkNow(): Promise<boolean> {
  if (timerId) clearTimeout(timerId);
  return tick();
}

/**
 * Whether the server answers now. With the loop running it is the usual check (offline mode
 * follows it). Without it (the app has no screen: Android Auto started the player alone) the
 * server is asked directly and nothing else changes.
 */
export async function isServerReachable(): Promise<boolean> {
  if (active) return checkNow();
  const server = getActiveServer();
  if (!server) return false;
  try {
    await withTimeout(pingServer(server), PING_TIMEOUT_MS);
    return true;
  } catch {
    return false;
  }
}

export function stop() {
  active = false;
  appStateSub?.remove();
  appStateSub = null;
  fastChecks = 0;
  stopNetworkBack?.();
  stopNetworkBack = null;
  if (timerId) {
    clearTimeout(timerId);
    timerId = null;
  }
}

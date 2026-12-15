/**
 * @file updateChecker.ts
 * @description Updates of the app from inside it. Fetches the GitHub releases of the monorepo,
 *   keeps only the newest mobile one (`mobile-vX.Y.Z`, web and desktop releases are ignored) and
 *   compares it with this version. A newer one shows the update bubble (UpdateBubble); "Update"
 *   downloads its APK and installs it with the native MusonicUpdater module: Android asks to
 *   confirm the first time, then (Android 12+) updates without asking. Android stops the app to
 *   replace it; a notification reopens it, and the bubble then says the new version is in.
 * @author DoodzProg
 * @version 2.0.0
 * @license CC-BY-NC-4.0
 */
import {AppState, Linking, NativeEventEmitter, NativeModules, PermissionsAndroid, Platform} from 'react-native';
import {create} from 'zustand';
import {
  isNewerVersion,
  latestRelease,
  type AppRelease,
  type GitHubRelease,
} from '@musonic/core/releases';
import {storage} from '../store/storage';

const updater: Updater | undefined = Platform.OS === 'android' ? NativeModules.MusonicUpdater : undefined;
/** This app's version, from Android (what an update compares with), else package.json. */
export const LOCAL_VERSION: string = updater?.version ?? require('../../package.json').version;
// `releases/latest` may point to a web or desktop release: read the list instead.
const GITHUB_API = 'https://api.github.com/repos/DoodzDev/Musonic/releases?per_page=50';
const FETCH_TIMEOUT_MS = 8000;
/** "Later" on a version hides it from the launch check this long (the profile button still shows it). */
const SNOOZE_MS = 24 * 3600 * 1000;
const SNOOZE_KEY = 'update.snoozed';
/** The version that ran last: a newer one now means an update was just installed. */
const LAST_VERSION_KEY = 'update.lastVersion';

type Updater = {
  /** Android's version name, without the build suffix ("-bench"). */
  version?: string;
  canInstall(): Promise<boolean>;
  openInstallSettings(): Promise<boolean>;
  download(url: string): Promise<string>;
  install(path: string): Promise<boolean>;
};
export type UpdateState =
  | {phase: 'hidden'}
  /** Manual check: already the newest. */
  | {phase: 'upToDate'}
  /** Manual check: GitHub unreachable. */
  | {phase: 'checkFailed'}
  /** First launch of a newer version. */
  | {phase: 'updated'}
  | {phase: 'available'; release: AppRelease}
  /** Android must let Musonic install apps first (once). */
  | {phase: 'permission'; release: AppRelease}
  | {phase: 'downloading'; release: AppRelease; received: number; total: number}
  /** Handed to Android: its confirmation, then the app restarts. */
  | {phase: 'installing'; release: AppRelease}
  | {phase: 'failed'; release: AppRelease; reason: 'download' | 'install' | 'signature'};

export const useUpdateStore = create<UpdateState>(() => ({phase: 'hidden'}));
const set = (s: UpdateState) => useUpdateStore.setState(s, true);

/** Newest published mobile release, or null if there is none. Throws on network/HTTP errors. */
async function fetchLatestMobileRelease(): Promise<AppRelease | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(GITHUB_API, {
      signal: controller.signal,
      // Always asked again (an unchanged list costs GitHub nothing): a list kept by the HTTP
      // cache could hide a new release.
      headers: {Accept: 'application/vnd.github.v3+json', 'Cache-Control': 'no-cache'},
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json: unknown = await res.json();
    return Array.isArray(json) ? latestRelease(json as GitHubRelease[], 'mobile') : null;
  } finally {
    clearTimeout(timer);
  }
}

function snoozed(version: string): boolean {
  try {
    const s = JSON.parse(storage.getString(SNOOZE_KEY) ?? 'null') as {version: string; at: number} | null;
    return !!s && s.version === version && Date.now() - s.at < SNOOZE_MS;
  } catch {
    return false;
  }
}

/** Whether this launch is the first one of a newer version (and remembers this version). */
function justUpdated(): boolean {
  const last = storage.getString(LAST_VERSION_KEY);
  storage.set(LAST_VERSION_KEY, LOCAL_VERSION);
  return !!last && isNewerVersion(LOCAL_VERSION, last);
}

/** At launch, at once: "Musonic X is installed" when this is the first launch of a newer version. */
export function announceIfUpdated(): boolean {
  if (!justUpdated()) return false;
  set({phase: 'updated'});
  return true;
}

/** At launch, a moment later: the bubble only when a newer version exists (and was not put off today). */
export async function checkForUpdateSilent(): Promise<void> {
  try {
    const release = await fetchLatestMobileRelease();
    if (release && isNewerVersion(release.version, LOCAL_VERSION) && !snoozed(release.version)) {
      set({phase: 'available', release});
    }
  } catch {
    // Silent check: no network, rate limit… try again next launch.
  }
}

/** From the profile: the bubble says what was found, up to date included. */
export async function checkForUpdate(): Promise<void> {
  try {
    const release = await fetchLatestMobileRelease();
    if (!release) throw new Error('no mobile release');
    set(isNewerVersion(release.version, LOCAL_VERSION) ? {phase: 'available', release} : {phase: 'upToDate'});
  } catch {
    set({phase: 'checkFailed'});
  }
}

/** Closes the bubble; "Later" on a version keeps it away from the launch check for a day. */
export function dismissUpdate(): void {
  const s = useUpdateStore.getState();
  if (s.phase === 'available' || s.phase === 'permission') {
    storage.set(SNOOZE_KEY, JSON.stringify({version: s.release.version, at: Date.now()}));
  }
  set({phase: 'hidden'});
}

let waitingForPermission: ReturnType<typeof AppState.addEventListener> | null = null;

/** Downloads and installs the release shown in the bubble. */
export async function startUpdate(): Promise<void> {
  const s = useUpdateStore.getState();
  if (s.phase !== 'available' && s.phase !== 'permission' && s.phase !== 'failed') return;
  const release = s.release;
  if (!updater || !release.apkUrl) {
    // No APK in the release (or no native module): its page, as before.
    Linking.openURL(release.url).catch(() => {});
    set({phase: 'hidden'});
    return;
  }
  if (!(await updater.canInstall())) {
    set({phase: 'permission', release});
    return;
  }
  set({phase: 'downloading', release, received: 0, total: release.apkSize ?? 0});
  let path: string;
  try {
    path = await updater.download(release.apkUrl);
  } catch {
    set({phase: 'failed', release, reason: 'download'});
    return;
  }
  // Android forbids the updated app to reopen itself: a notification does it, so it may post one.
  if (Platform.OS === 'android' && Platform.Version >= 33) {
    await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(() => null);
  }
  set({phase: 'installing', release});
  try {
    await updater.install(path);
  } catch (e) {
    const code = (e as {code?: string}).code;
    set({phase: 'failed', release, reason: code === 'signature' ? 'signature' : 'install'});
  }
}

/** Opens Android's switch; coming back with it on, the update goes on by itself. */
export async function allowInstalls(): Promise<void> {
  if (!updater) return;
  await updater.openInstallSettings().catch(() => {});
  waitingForPermission?.remove();
  waitingForPermission = AppState.addEventListener('change', async next => {
    if (next !== 'active') return;
    waitingForPermission?.remove();
    waitingForPermission = null;
    if (useUpdateStore.getState().phase === 'permission' && (await updater.canInstall())) startUpdate();
  });
}

if (updater) {
  const events = new NativeEventEmitter(NativeModules.MusonicUpdater);
  events.addListener('musonic-update-progress', ({received, total}: {received: number; total: number}) => {
    const s = useUpdateStore.getState();
    if (s.phase === 'downloading') set({...s, received, total: total || s.total});
  });
  events.addListener('musonic-update-status', ({status}: {status: string}) => {
    const s = useUpdateStore.getState();
    if (s.phase !== 'installing') return;
    // Refused in Android's dialog: back to the offer, nothing lost.
    if (status === 'cancelled') set({phase: 'available', release: s.release});
    else if (status === 'failed') set({phase: 'failed', release: s.release, reason: 'install'});
  });
}

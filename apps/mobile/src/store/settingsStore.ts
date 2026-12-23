/**
 * @file settingsStore.ts
 * @description Zustand + MMKV store for user preferences: server credentials,
 *   language, waveform display, crossfade, mono audio, rotation lock, landscape
 *   nav bar position, fullscreen mode (hides the OS status bar), the
 *   landscape full-player cover/progress column order, haptic feedback and
 *   the "Previous always goes back" playback rule, and the Library view
 *   (list or grid, pinned items) and the sort of My Music, the Basic /
 *   Advanced settings mode, the start tab and the date on the Home, and the
 *   network rules: downloads on Wi-Fi only, streaming quality per network,
 *   and the storage limit for downloads, and accounts. Accounts keep a device key or a token rather
 *   than the password (ADR-021).
 *   Persisted across restarts; consumed by RootNavigator to gate the server-setup flow.
 * @author DoodzProg
 * @version 1.12.1
 * @license CC-BY-NC-4.0
 */
import type {VolumeMode} from '@musonic/core/loudness';
import {create} from 'zustand';
import {persist, createJSONStorage} from 'zustand/middleware';
import {mmkvStorage} from './storage';
import {migrateSettings, SETTINGS_VERSION} from './settingsMigrations';

export type Locale = 'fr' | 'en';
/** Chosen language: a fixed one, or the phone's. */
export type LocalePref = Locale | 'system';
export type SettingsMode = 'basic' | 'advanced';
export type StartTab = 'Home' | 'Search' | 'Library';
/** Max streaming bitrate in kbit/s; 0 = original file. */
export type StreamQuality = 0 | 320 | 192 | 128;
/** Download storage cap in MB; 0 = none. */
export type StorageLimitMB = 0 | 2048 | 5120 | 10240;
export type LibrarySortMode = 'recent' | 'added' | 'alpha' | 'custom';
export type AllSongsSortMode = 'az' | 'artist' | 'recent';
export type NavBarPosition = 'left' | 'right';
export type LibraryViewMode = 'list' | 'grid';
export type FullPlayerCoverSide = 'left' | 'right';

/**
 * A saved account. Secrets (never log them): on Musonic Server only the device
 * key is kept (`apiKey`, ADR-021); on other Subsonic servers a fixed token
 * (`token` + `salt`); `password` stays only for servers that refuse tokens,
 * or until an account saved by an older version is upgraded.
 */
export type Server = {
  id: string;
  name: string;
  url: string;
  username: string;
  password: string;
  /** Musonic Server device key, and its id to revoke it. */
  apiKey?: string;
  apiKeyId?: string;
  /** Subsonic token md5(password + salt) and its salt, fixed for the account. */
  token?: string;
  salt?: string;
};

/** Why an account has to sign in again: key revoked, account suspended, password changed. */
export type AuthProblem = {
  url: string;
  username: string;
  reason: 'revoked' | 'suspended' | 'credentials';
};

type SettingsState = {
  servers: Server[];
  activeServerId: string | null;
  crossfadeDuration: number;
  setCrossfadeDuration: (duration: number) => void;
  /** Every song (or album) equally loud. */
  volumeMode: VolumeMode;
  setVolumeMode: (mode: VolumeMode) => void;
  addServer: (server: Server) => void;
  /** Replaces a saved account (same id), e.g. once its password is traded for a key. */
  updateServer: (server: Server) => void;
  removeServer: (id: string) => void;
  /** Set when the active account was refused; the setup screen explains it (kept across a restart). */
  authProblem: AuthProblem | null;
  setAuthProblem: (problem: AuthProblem | null) => void;
  setActiveServer: (id: string) => void;
  disconnectServer: () => void;
  getActiveServer: () => Server | null;
  locale: LocalePref;
  setLocale: (locale: LocalePref) => void;
  /** Advanced shows the fine-grained settings too. */
  settingsMode: SettingsMode;
  setSettingsMode: (mode: SettingsMode) => void;
  /** Tab shown when the app starts. */
  startTab: StartTab;
  setStartTab: (tab: StartTab) => void;
  /** Date above the Home title. */
  showHomeDate: boolean;
  setShowHomeDate: (show: boolean) => void;
  /** Player: the time left (« −8:24 ») instead of the track's length, on the right of the bar. */
  showRemainingTime: boolean;
  setShowRemainingTime: (show: boolean) => void;
  /** Downloads wait for Wi-Fi; on mobile data the user is asked each time. */
  downloadWifiOnly: boolean;
  setDownloadWifiOnly: (only: boolean) => void;
  streamQualityWifi: StreamQuality;
  setStreamQualityWifi: (q: StreamQuality) => void;
  streamQualityMobile: StreamQuality;
  setStreamQualityMobile: (q: StreamQuality) => void;
  /** Most space downloads may use, in MB; 0 = no limit. */
  storageLimitMB: StorageLimitMB;
  setStorageLimitMB: (mb: StorageLimitMB) => void;
  useWaveformScrubber: boolean;
  setUseWaveformScrubber: (use: boolean) => void;
  rotationLocked: boolean;
  setRotationLocked: (locked: boolean) => void;
  navBarPosition: NavBarPosition;
  setNavBarPosition: (position: NavBarPosition) => void;
  isFullscreenMode: boolean;
  setIsFullscreenMode: (enabled: boolean) => void;
  fullPlayerCoverSide: FullPlayerCoverSide;
  setFullPlayerCoverSide: (side: FullPlayerCoverSide) => void;
  isAutoplayEnabled: boolean;
  setIsAutoplayEnabled: (enabled: boolean) => void;
  /** Previous always goes to the previous track (no 3-second restart, C1). */
  isAlwaysPrevious: boolean;
  setIsAlwaysPrevious: (enabled: boolean) => void;
  hapticsEnabled: boolean;
  setHapticsEnabled: (enabled: boolean) => void;
  /** The shuffle button's third state, magic (suggestions mixed in); off: on / off only. */
  isMagicShuffleEnabled: boolean;
  setIsMagicShuffleEnabled: (enabled: boolean) => void;
  isAutoDownloadEnabled: boolean;
  setIsAutoDownloadEnabled: (enabled: boolean) => void;
  isOfflineMode: boolean;
  setOfflineMode: (v: boolean) => void;
  autoOnlineMode: boolean;
  setAutoOnlineMode: (v: boolean) => void;
  shuffleMode: 'off' | 'on' | 'magic';
  setShuffleMode: (mode: 'off' | 'on' | 'magic') => void;
  repeatMode: 'none' | 'all' | 'one';
  setRepeatMode: (mode: 'none' | 'all' | 'one') => void;
  librarySortMode: LibrarySortMode;
  setLibrarySortMode: (mode: LibrarySortMode) => void;
  lastPlayedPlaylists: Record<string, number>;
  setLastPlayedPlaylist: (id: string, ts: number) => void;
  libraryViewMode: LibraryViewMode;
  setLibraryViewMode: (mode: LibraryViewMode) => void;
  /** Library items pinned on top of their tab (playlist, album or artist ids). */
  pinnedLibraryIds: string[];
  /** Order of My Music. */
  allSongsSortMode: AllSongsSortMode;
  setAllSongsSortMode: (mode: AllSongsSortMode) => void;
  togglePinnedLibraryId: (id: string) => void;
};

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      servers: [],
      activeServerId: null,
      crossfadeDuration: 0,
      setCrossfadeDuration: duration => set({crossfadeDuration: duration}),
      volumeMode: 'off',
      setVolumeMode: mode => set({volumeMode: mode}),
      addServer: server =>
        set(state => ({servers: [...state.servers, server]})),
      updateServer: server =>
        set(state => ({servers: state.servers.map(s => (s.id === server.id ? server : s))})),
      authProblem: null,
      setAuthProblem: problem => set({authProblem: problem}),
      removeServer: id =>
        set(state => ({servers: state.servers.filter(s => s.id !== id)})),
      setActiveServer: id => set({activeServerId: id}),
      disconnectServer: () => set({activeServerId: null}),
      locale: 'system',
      setLocale: locale => set({locale}),
      settingsMode: 'basic',
      setSettingsMode: mode => set({settingsMode: mode}),
      startTab: 'Home',
      setStartTab: tab => set({startTab: tab}),
      showHomeDate: true,
      setShowHomeDate: show => set({showHomeDate: show}),
      showRemainingTime: false,
      setShowRemainingTime: show => set({showRemainingTime: show}),
      downloadWifiOnly: true,
      setDownloadWifiOnly: only => set({downloadWifiOnly: only}),
      streamQualityWifi: 0,
      setStreamQualityWifi: q => set({streamQualityWifi: q}),
      streamQualityMobile: 192,
      setStreamQualityMobile: q => set({streamQualityMobile: q}),
      storageLimitMB: 0,
      setStorageLimitMB: mb => set({storageLimitMB: mb}),
      useWaveformScrubber: false,
      setUseWaveformScrubber: use => set({useWaveformScrubber: use}),
      rotationLocked: false,
      setRotationLocked: locked => set({rotationLocked: locked}),
      navBarPosition: 'left',
      setNavBarPosition: position => set({navBarPosition: position}),
      isFullscreenMode: false,
      setIsFullscreenMode: enabled => set({isFullscreenMode: enabled}),
      fullPlayerCoverSide: 'left',
      setFullPlayerCoverSide: side => set({fullPlayerCoverSide: side}),
      isAutoplayEnabled: true,
      setIsAutoplayEnabled: enabled => set({isAutoplayEnabled: enabled}),
      isAlwaysPrevious: false,
      setIsAlwaysPrevious: enabled => set({isAlwaysPrevious: enabled}),
      hapticsEnabled: true,
      setHapticsEnabled: enabled => set({hapticsEnabled: enabled}),
      isMagicShuffleEnabled: true,
      setIsMagicShuffleEnabled: enabled => set({isMagicShuffleEnabled: enabled}),
      isAutoDownloadEnabled: false,
      setIsAutoDownloadEnabled: enabled => set({isAutoDownloadEnabled: enabled}),
      isOfflineMode: false,
      setOfflineMode: v => set({isOfflineMode: v}),
      autoOnlineMode: true,
      setAutoOnlineMode: v => set({autoOnlineMode: v}),
      shuffleMode: 'off',
      setShuffleMode: mode => set({shuffleMode: mode}),
      repeatMode: 'none',
      setRepeatMode: mode => set({repeatMode: mode}),
      librarySortMode: 'recent',
      setLibrarySortMode: mode => set({librarySortMode: mode}),
      lastPlayedPlaylists: {},
      setLastPlayedPlaylist: (id, ts) =>
        set(s => ({lastPlayedPlaylists: {...s.lastPlayedPlaylists, [id]: ts}})),
      libraryViewMode: 'list',
      setLibraryViewMode: mode => set({libraryViewMode: mode}),
      pinnedLibraryIds: [],
      allSongsSortMode: 'az',
      setAllSongsSortMode: mode => set({allSongsSortMode: mode}),
      togglePinnedLibraryId: id =>
        set(s => ({
          pinnedLibraryIds: s.pinnedLibraryIds.includes(id)
            ? s.pinnedLibraryIds.filter(p => p !== id)
            : [...s.pinnedLibraryIds, id],
        })),
      getActiveServer: () => {
        const {servers, activeServerId} = get();
        return servers.find(s => s.id === activeServerId) ?? null;
      },
    }),
    {
      name: 'musonic-settings',
      storage: createJSONStorage(() => mmkvStorage),
      // Bump on any change to the persisted shape and handle the old version in `migrate`.
      // Without `migrate`, a version mismatch discards the stored data.
      version: SETTINGS_VERSION,
      migrate: (persistedState, version) =>
        migrateSettings(persistedState, version) as SettingsState,
    },
  ),
);

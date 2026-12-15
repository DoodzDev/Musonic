/**
 * @file updateChecker.test.ts
 * @description Unit tests for the update checker: only `mobile-v…` releases may offer an
 *   update (web and desktop releases are ignored), "Later" puts a version off, the first launch
 *   of a newer version says it is installed, and "Update" downloads then installs the APK.
 * @author DoodzProg
 * @version 2.0.0
 * @license CC-BY-NC-4.0
 */
const mockStore = new Map<string, string>();
// Built inside the factory: it runs when the checker is imported, before this file's constants.
jest.mock('react-native', () => ({
  AppState: {addEventListener: jest.fn(() => ({remove: jest.fn()}))},
  Linking: {openURL: jest.fn(() => Promise.resolve())},
  NativeModules: {
    MusonicUpdater: {
      version: '1.0.6',
      canInstall: jest.fn(),
      openInstallSettings: jest.fn(),
      download: jest.fn(),
      install: jest.fn(),
    },
  },
  NativeEventEmitter: jest.fn(() => ({addListener: jest.fn()})),
  PermissionsAndroid: {request: jest.fn(() => Promise.resolve('granted')), PERMISSIONS: {POST_NOTIFICATIONS: 'n'}},
  Platform: {OS: 'android', Version: 35},
}));
jest.mock('../../src/store/storage', () => ({
  storage: {
    getString: (k: string) => mockStore.get(k),
    set: (k: string, v: string) => mockStore.set(k, v),
  },
}));

import {
  announceIfUpdated,
  checkForUpdate,
  checkForUpdateSilent,
  dismissUpdate,
  startUpdate,
  useUpdateStore,
} from '../../src/services/updateChecker';

const mockUpdater = require('react-native').NativeModules.MusonicUpdater as Record<string, jest.Mock>;

const release = (tag_name: string) => ({
  tag_name,
  html_url: `https://github.test/${tag_name}`,
  assets: [{name: 'Musonic.apk', browser_download_url: `https://github.test/${tag_name}/Musonic.apk`, size: 10}],
});

function mockReleases(list: unknown[]) {
  globalThis.fetch = jest.fn().mockResolvedValue({ok: true, json: async () => list}) as jest.Mock;
}

const phase = () => useUpdateStore.getState().phase;

describe('updateChecker', () => {
  beforeEach(() => {
    mockStore.clear();
    useUpdateStore.setState({phase: 'hidden'}, true);
    jest.clearAllMocks();
  });

  it('offers a newer mobile release', async () => {
    mockReleases([release('web-v0.1.0'), release('mobile-v1.0.7'), release('mobile-v1.0.6')]);
    await checkForUpdateSilent();
    const s = useUpdateStore.getState();
    expect(s.phase === 'available' && s.release.version).toBe('1.0.7');
  });

  it('never offers a web or desktop release', async () => {
    mockReleases([release('web-v9.0.0'), release('desktop-v9.0.0'), release('mobile-v1.0.6')]);
    await checkForUpdateSilent();
    expect(phase()).toBe('hidden');
  });

  it('says it is up to date on a manual check', async () => {
    mockReleases([release('web-v9.0.0'), release('mobile-v1.0.6')]);
    await checkForUpdate();
    expect(phase()).toBe('upToDate');
  });

  it('stays silent on network errors in the silent check, says so on a manual one', async () => {
    globalThis.fetch = jest.fn().mockRejectedValue(new Error('offline')) as jest.Mock;
    await checkForUpdateSilent();
    expect(phase()).toBe('hidden');
    await checkForUpdate();
    expect(phase()).toBe('checkFailed');
  });

  it('"Later" puts the version off at launch, not from the profile', async () => {
    mockReleases([release('mobile-v1.0.7')]);
    await checkForUpdateSilent();
    dismissUpdate();
    await checkForUpdateSilent();
    expect(phase()).toBe('hidden');
    await checkForUpdate();
    expect(phase()).toBe('available');
  });

  it('says "installed" on the first launch of a newer version only', () => {
    mockStore.set('update.lastVersion', '1.0.5');
    expect(announceIfUpdated()).toBe(true);
    expect(phase()).toBe('updated');
    expect(announceIfUpdated()).toBe(false);
  });

  it('asks for the install permission first, then downloads and installs', async () => {
    mockReleases([release('mobile-v1.0.7')]);
    await checkForUpdateSilent();
    mockUpdater.canInstall.mockResolvedValueOnce(false);
    await startUpdate();
    expect(phase()).toBe('permission');
    expect(mockUpdater.download).not.toHaveBeenCalled();

    mockUpdater.canInstall.mockResolvedValueOnce(true);
    mockUpdater.download.mockResolvedValueOnce('/cache/Musonic.apk');
    mockUpdater.install.mockResolvedValueOnce(true);
    await startUpdate();
    expect(mockUpdater.download).toHaveBeenCalledWith('https://github.test/mobile-v1.0.7/Musonic.apk');
    expect(mockUpdater.install).toHaveBeenCalledWith('/cache/Musonic.apk');
    expect(phase()).toBe('installing');
  });

  it('tells a package signed with another key apart from other failures', async () => {
    mockReleases([release('mobile-v1.0.7')]);
    await checkForUpdateSilent();
    mockUpdater.canInstall.mockResolvedValue(true);
    mockUpdater.download.mockResolvedValue('/cache/Musonic.apk');
    mockUpdater.install.mockRejectedValueOnce(Object.assign(new Error('key'), {code: 'signature'}));
    await startUpdate();
    const s = useUpdateStore.getState();
    expect(s.phase === 'failed' && s.reason).toBe('signature');
  });
});

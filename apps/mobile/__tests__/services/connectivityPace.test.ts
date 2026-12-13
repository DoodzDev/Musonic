/**
 * @file connectivityPace.test.ts
 * @description AUD-018b M07: the server check runs every 10 s on screen, every minute in
 *   the background while the server answers, and keeps the quick pace when it fails.
 * @author DoodzProg
 */
import {AppState} from 'react-native';

const mockPing = jest.fn();
jest.mock('../../src/api/client', () => ({
  getActiveServer: () => ({url: 'http://server'}),
  pingServer: (...a: unknown[]) => mockPing(...a),
  PingError: class extends Error {},
  reportAuthProblem: jest.fn(),
}));
jest.mock('../../src/store/networkStore', () => ({useNetworkStore: {getState: () => ({setServerReachable: jest.fn()})}}));
jest.mock('../../src/store/downloadStore', () => ({useDownloadStore: {getState: () => ({backfillCovers: jest.fn()})}}));
jest.mock('../../src/store/settingsStore', () => ({useSettingsStore: {getState: () => ({isOfflineMode: false, autoOnlineMode: true, setOfflineMode: jest.fn()})}}));
jest.mock('../../src/services/offlinePlaylistCovers', () => ({syncPlaylistCovers: jest.fn()}));
jest.mock('../../src/services/shortIds/live', () => ({checkShortIds: () => Promise.resolve()}));
jest.mock('../../src/services/onlineIds', () => ({setMusonicServer: jest.fn()}));
jest.mock('../../src/services/onlineIdsMigration', () => ({markOnlineIdsPending: jest.fn()}));

import {start} from '../../src/services/connectivityService';

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

function setAppState(value: string) {
  Object.defineProperty(AppState, 'currentState', {value, configurable: true});
}

describe('connectivity pace', () => {
  let stop: () => void;
  beforeEach(() => {
    jest.useFakeTimers();
    mockPing.mockReset();
  });
  afterEach(() => {
    stop?.();
    jest.useRealTimers();
  });

  it('checks every 10 s on screen, every minute in the background', async () => {
    mockPing.mockResolvedValue({musonic: false});
    setAppState('active');
    stop = start();
    await flush();
    expect(mockPing).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(10_000);
    await flush();
    expect(mockPing).toHaveBeenCalledTimes(2);

    setAppState('background');
    jest.advanceTimersByTime(10_000);
    await flush();
    expect(mockPing).toHaveBeenCalledTimes(3); // scheduled while on screen
    jest.advanceTimersByTime(30_000);
    await flush();
    expect(mockPing).toHaveBeenCalledTimes(3); // now a minute apart
    jest.advanceTimersByTime(30_000);
    await flush();
    expect(mockPing).toHaveBeenCalledTimes(4);
  });

  it('keeps the quick pace in the background while the server fails', async () => {
    mockPing.mockRejectedValue(new Error('unreachable'));
    setAppState('background');
    stop = start();
    await flush();
    jest.advanceTimersByTime(5_000);
    await flush();
    expect(mockPing).toHaveBeenCalledTimes(2);
  });
});

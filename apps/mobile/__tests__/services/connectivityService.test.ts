/**
 * @file connectivityService.test.ts
 * @description Unit tests for the playback engine's server check: it answers
 *   while the ping loop is stopped (no screen: the car started the player
 *   alone), without switching the app to offline mode. When the phone gets
 *   its network back, the server is asked at once, then at a short interval
 *   (ISS-062).
 * @author DoodzProg
 * @version 1.1.0
 * @license CC-BY-NC-4.0
 */
const mockPing = jest.fn();
let mockServer: {id: string} | null = {id: 's1'};
const mockSetOfflineMode = jest.fn();

jest.mock('../../src/api/client', () => ({
  getActiveServer: () => mockServer,
  pingServer: (...args: unknown[]) => mockPing(...args),
  PingError: class PingError extends Error {},
  reportAuthProblem: jest.fn(),
}));
jest.mock('../../src/store/downloadStore', () => ({
  useDownloadStore: {getState: () => ({backfillCovers: async () => {}})},
}));
jest.mock('../../src/services/offlinePlaylistCovers', () => ({syncPlaylistCovers: async () => {}}));
jest.mock('../../src/store/settingsStore', () => ({
  useSettingsStore: {getState: () => ({isOfflineMode: false, autoOnlineMode: true, setOfflineMode: mockSetOfflineMode})},
}));
jest.mock('../../src/services/shortIds/live', () => ({checkShortIds: async () => {}}));
jest.mock('../../src/services/onlineIds', () => ({setMusonicServer: jest.fn()}));
jest.mock('../../src/services/onlineIdsMigration', () => ({markOnlineIdsPending: jest.fn()}));
jest.mock('../../src/services/scrobbleQueue', () => ({flushActivePlays: jest.fn()}));
let mockNetworkBack: (() => void) | null = null;
jest.mock('../../src/services/network', () => ({
  onPhoneNetworkBack: (listener: () => void) => {
    mockNetworkBack = listener;
    return () => {
      mockNetworkBack = null;
    };
  },
}));

import {isServerReachable, start} from '../../src/services/connectivityService';
import {useNetworkStore} from '../../src/store/networkStore';

// Each check arms a timeout that nothing clears.
jest.useFakeTimers();

beforeEach(() => {
  mockPing.mockReset();
  mockSetOfflineMode.mockReset();
  mockServer = {id: 's1'};
  useNetworkStore.setState({serverReachable: true});
});

describe('isServerReachable, ping loop stopped', () => {
  it('asks the server itself and says it answers', async () => {
    mockPing.mockResolvedValue({musonic: true});
    await expect(isServerReachable()).resolves.toBe(true);
    expect(mockPing).toHaveBeenCalledTimes(1);
  });

  it('says the server is away without touching offline mode or the banner', async () => {
    mockPing.mockRejectedValue(new Error('unreachable'));
    for (let i = 0; i < 5; i++) await expect(isServerReachable()).resolves.toBe(false);
    expect(mockSetOfflineMode).not.toHaveBeenCalled();
    expect(useNetworkStore.getState().serverReachable).toBe(true);
  });

  it('is false without a server', async () => {
    mockServer = null;
    await expect(isServerReachable()).resolves.toBe(false);
    expect(mockPing).not.toHaveBeenCalled();
  });
});

describe('isServerReachable, ping loop running', () => {
  it('is the usual check: the banner follows', async () => {
    mockPing.mockRejectedValue(new Error('unreachable'));
    const stop = start();
    await expect(isServerReachable()).resolves.toBe(false);
    expect(useNetworkStore.getState().serverReachable).toBe(false);
    mockPing.mockResolvedValue({musonic: false});
    await expect(isServerReachable()).resolves.toBe(true);
    expect(useNetworkStore.getState().serverReachable).toBe(true);
    stop();
  });
});

describe('phone network back', () => {
  /** Lets the pending ping promises settle. */
  async function flush() {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }

  it('asks the server at once, then every 1.5 s instead of 5 s, until it answers', async () => {
    mockPing.mockRejectedValue(new Error('unreachable'));
    const stop = start();
    await flush();
    expect(mockPing).toHaveBeenCalledTimes(1);

    mockNetworkBack?.();
    await flush();
    expect(mockPing).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(1_500);
    await flush();
    expect(mockPing).toHaveBeenCalledTimes(3);

    mockPing.mockResolvedValue({musonic: true});
    jest.advanceTimersByTime(1_500);
    await flush();
    expect(mockPing).toHaveBeenCalledTimes(4);
    expect(useNetworkStore.getState().serverReachable).toBe(true);

    // Answered: back to the normal 10 s interval.
    jest.advanceTimersByTime(1_500);
    await flush();
    expect(mockPing).toHaveBeenCalledTimes(4);
    stop();
  });

  it('stops listening once the loop is stopped', () => {
    mockPing.mockRejectedValue(new Error('unreachable'));
    const stop = start();
    expect(mockNetworkBack).not.toBeNull();
    stop();
    expect(mockNetworkBack).toBeNull();
  });
});

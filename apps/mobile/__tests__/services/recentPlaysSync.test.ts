/**
 * @file recentPlaysSync.test.ts
 * @description "Recently played" shared through Musonic Server (issue #18).
 * @author DoodzProg
 * @license CC-BY-NC-4.0
 */
jest.mock('../../src/store/storage', () => ({
  mmkvStorage: {getItem: () => null, setItem: () => {}, removeItem: () => {}},
}));
const mockServer: {plays: any[] | null; added: any[]; down: boolean} = {plays: [], added: [], down: false};
jest.mock('../../src/api/endpoints/recent', () => ({
  getRecentPlays: jest.fn(async () => {
    if (mockServer.down) throw new Error('unreachable');
    return mockServer.plays;
  }),
  addRecentPlay: jest.fn(async (p: any) => {
    mockServer.added.push(p);
  }),
}));
let mockAccount: string | null = 'srv1';
jest.mock('../../src/store/settingsStore', () => ({
  useSettingsStore: {getState: () => ({activeServerId: mockAccount, isOfflineMode: false})},
}));
let mockMusonic = true;
jest.mock('../../src/services/onlineIds', () => ({isMusonicServer: () => mockMusonic}));

import {useRecentPlaysStore} from '../../src/store/recentPlaysStore';
import {syncRecentPlays, sendRecentPlay} from '../../src/services/home/recentPlaysSync';

const play = (kind: string, id: string, playedAt: number) => ({kind, id, name: id, playedAt}) as any;

beforeEach(() => {
  mockServer.plays = [];
  mockServer.added = [];
  mockServer.down = false;
  mockAccount = 'srv1';
  mockMusonic = true;
  useRecentPlaysStore.setState({plays: [], account: undefined});
});

it('merges the server list with this device and sends what it missed', async () => {
  useRecentPlaysStore.setState({plays: [play('album', 'a', 30), play('song', 's', 10)]});
  mockServer.plays = [play('mix', 'Rock', 40), play('album', 'a', 50)];
  await syncRecentPlays();
  expect(useRecentPlaysStore.getState().plays.map(p => p.id)).toEqual(['a', 'Rock', 's']);
  expect(useRecentPlaysStore.getState().account).toBe('srv1');
  expect(mockServer.added.map(p => p.id)).toEqual(['s']);
});

it('never sends another account\'s launches', async () => {
  useRecentPlaysStore.setState({plays: [play('song', 'old', 10)], account: 'other'});
  mockServer.plays = [play('album', 'a', 5)];
  await syncRecentPlays();
  expect(mockServer.added).toEqual([]);
  expect(useRecentPlaysStore.getState().plays.map(p => p.id)).toEqual(['a']);
});

it('keeps this device\'s list when the server has none or cannot be reached', async () => {
  useRecentPlaysStore.setState({plays: [play('song', 's', 10)]});
  mockServer.plays = null;
  await syncRecentPlays();
  mockServer.down = true;
  await syncRecentPlays();
  expect(useRecentPlaysStore.getState().plays.map(p => p.id)).toEqual(['s']);
  expect(mockServer.added).toEqual([]);
});

it('sends a launch only to Musonic Server', async () => {
  mockMusonic = false;
  sendRecentPlay(play('song', 's', 1));
  await syncRecentPlays();
  mockMusonic = true;
  sendRecentPlay(play('song', 's', 1));
  sendRecentPlay(null);
  await Promise.resolve();
  expect(mockServer.added.map(p => p.id)).toEqual(['s']);
});

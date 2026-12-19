/**
 * @file recapStore.test.ts
 * @description ADR-038: the recaps and whether statistics exist belong to the active account
 *   (another account, or another server, never shows them); a recap is announced until
 *   opened, per account.
 * @author DoodzProg
 */
let mockAccount: string | null = 'a1';
jest.mock('../../src/store/storage', () => ({
  mmkvStorage: {getItem: () => null, setItem: () => {}, removeItem: () => {}},
}));
jest.mock('../../src/store/settingsStore', () => ({
  useSettingsStore: Object.assign(() => mockAccount, {getState: () => ({activeServerId: mockAccount})}),
}));
jest.mock('../../src/api/endpoints/stats', () => ({getRecaps: jest.fn()}));

import {recapsOf, unseenRecap, useRecapStore} from '../../src/store/recapStore';
import {getRecaps} from '../../src/api/endpoints/stats';

const november = {period: '2026-11', kind: 'month' as const, plays: 30, soFar: false};
const state = () => recapsOf(useRecapStore.getState(), mockAccount);

beforeEach(() => {
  mockAccount = 'a1';
  useRecapStore.setState({account: null, available: null, recaps: [], seen: []});
});

it('knows whether the active account’s server offers statistics', async () => {
  (getRecaps as jest.Mock).mockResolvedValueOnce([november]);
  await useRecapStore.getState().refresh();
  expect(state()).toMatchObject({available: true, recaps: [november]});
  // Unreachable: what is known of this account stays.
  (getRecaps as jest.Mock).mockRejectedValueOnce(new Error('offline'));
  await useRecapStore.getState().refresh();
  expect(state().available).toBe(true);
});

it('never shows an account’s recaps to another one', async () => {
  (getRecaps as jest.Mock).mockResolvedValueOnce([november]);
  await useRecapStore.getState().refresh();
  // Another account, its server unreachable: nothing of the first one.
  mockAccount = 'a2';
  expect(state()).toEqual({available: null, recaps: [], seen: []});
  (getRecaps as jest.Mock).mockRejectedValueOnce(new Error('offline'));
  await useRecapStore.getState().refresh();
  expect(state()).toEqual({available: null, recaps: [], seen: []});
  // A server without statistics (Navidrome).
  (getRecaps as jest.Mock).mockResolvedValueOnce(null);
  await useRecapStore.getState().refresh();
  expect(state()).toMatchObject({available: false, recaps: []});
});

it('remembers an opened recap once, for its account only', () => {
  useRecapStore.getState().markSeen(november);
  useRecapStore.getState().markSeen(november);
  expect(state().seen).toEqual(['2026-11']);
  expect(unseenRecap([november], state().seen)).toBeNull();
  mockAccount = 'a2';
  expect(unseenRecap([november], state().seen)).toEqual(november);
});

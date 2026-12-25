/**
 * @file accountCaches.test.ts
 * @description The saved lists of an account are not shown to the next one.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
const mockSaved = new Map<string, unknown>();
jest.mock('../../src/store/storage', () => ({
  storage: {
    getString: (k: string) => mockSaved.get(k),
    getNumber: (k: string) => mockSaved.get(k),
    getBoolean: (k: string) => mockSaved.get(k),
    set: (k: string, v: unknown) => { mockSaved.set(k, v); },
    delete: (k: string) => { mockSaved.delete(k); },
  },
  mmkvStorage: {getItem: () => null, setItem: () => {}, removeItem: () => {}},
}));
jest.mock('../../src/api/endpoints/playlists', () => ({}));
jest.mock('../../src/api/endpoints/library', () => ({}));

import {SONG_COUNT_KEY} from '../../src/store/accountCaches';
import {usePlaylistCacheStore} from '../../src/store/playlistCacheStore';
import {useSettingsStore, type Server} from '../../src/store/settingsStore';

const server = (id: string, username: string) => ({id, name: id, url: 'https://music.example', username}) as Server;
const signIn = (s: Server) => useSettingsStore.setState({servers: [s], activeServerId: s.id});

it('drops the lists when another account signs in, not when the same one comes back', () => {
  signIn(server('1', 'alice'));
  mockSaved.set(SONG_COUNT_KEY, 31);
  usePlaylistCacheStore.setState({cachedPlaylists: [{id: 'p', name: 'Alice', songCount: 1}] as never});

  useSettingsStore.setState({activeServerId: null, servers: []});
  signIn(server('2', 'Alice'));
  expect(mockSaved.get(SONG_COUNT_KEY)).toBe(31);

  signIn(server('3', 'bob'));
  expect(mockSaved.get(SONG_COUNT_KEY)).toBeUndefined();
  expect(usePlaylistCacheStore.getState().cachedPlaylists).toEqual([]);
});

/**
 * @file accountCaches.ts
 * @description The lists kept on the phone to open fast and offline (songs, playlists, albums,
 *   artists) belong to one account. When another one signs in they are dropped: they showed the
 *   songs and playlists of the account before, offline and until the server answered. The server
 *   gives them again; downloads are kept apart (`downloadStore`).
 *   Imported by `index.js`, before any screen reads those lists.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import {accountKey} from './downloadAccounts';
import {useLibraryCacheStore} from './libraryCacheStore';
import {usePlaylistCacheStore} from './playlistCacheStore';
import {useSettingsStore} from './settingsStore';
import {storage} from './storage';

/** Songs of the last "My Music" list (saved by that screen): the real count of songs. */
export const SONG_COUNT_KEY = 'all-songs-count-v1';
/** Device copy of that list. */
export const ALL_SONGS_KEY = 'all-songs-cache-v1';
/** `ETag` of that copy on a Musonic Server. */
export const ALL_SONGS_ETAG_KEY = 'all-songs-etag-v1';
/** The account the lists belong to. */
const OWNER_KEY = 'account-lists-owner';

function follow(): void {
  const {servers, activeServerId} = useSettingsStore.getState();
  const active = servers.find(s => s.id === activeServerId);
  // Signed out: the same account may come back.
  if (!active) return;
  const account = accountKey(active);
  const owner = storage.getString(OWNER_KEY);
  if (owner === account) return;
  storage.set(OWNER_KEY, account);
  // Lists saved before the owner was noted: the signed-in account's, most likely.
  if (owner === undefined) return;
  for (const key of [SONG_COUNT_KEY, ALL_SONGS_KEY, ALL_SONGS_ETAG_KEY]) storage.delete(key);
  useLibraryCacheStore.setState({albums: [], artists: [], starredAlbumIds: [], starredArtistIds: [], songTotal: null});
  usePlaylistCacheStore.setState({savedTrackIds: [], savedSet: new Set(), cachedPlaylists: [], cachedPlaylistSongs: {}, cachedLikedSongs: []});
}

follow();
useSettingsStore.subscribe((s, prev) => {
  if (s.activeServerId !== prev.activeServerId) follow();
});

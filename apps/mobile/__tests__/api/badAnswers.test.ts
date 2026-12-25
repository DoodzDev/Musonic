/**
 * @file badAnswers.test.ts
 * @description Answers a server or Deezer may really send: a web page instead of JSON, null
 *   fields, items without a name. The app gets an error it handles, or items it can show.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
jest.mock('../../src/store/storage', () => ({storage: {getString: () => undefined, set: () => {}, delete: () => {}}, mmkvStorage: {getItem: () => null, setItem: () => {}, removeItem: () => {}}}));
jest.mock('../../src/store/localCovers', () => ({getLocalCoverUri: () => undefined}));
jest.mock('../../src/store/networkStore', () => ({useNetworkStore: {getState: () => ({setOffline: () => {}, setServerReachable: () => {}})}}));

import {configureClient, subsonicGet} from '../../src/api/client';
import {enrichTracksWithAlbumType, getArtistImage, getDeezerArtistTopTracks, getDeezerRelatedArtists} from '../../src/api/deezer';

function answer(json: () => Promise<unknown>) {
  (globalThis as any).fetch = jest.fn(async () => ({ok: true, status: 200, json}));
}

describe('a server that answers badly', () => {
  beforeEach(() => configureClient({id: '1', name: 's', url: 'https://music.example.com', username: 'u', password: 'p'} as any));

  it.each([
    ['a web page', async () => { throw new SyntaxError('Unexpected token <'); }],
    ['null', async () => null],
    ['another API', async () => ({hello: 1})],
  ])('says it is not a Subsonic answer: %s', async (_, json) => {
    answer(json as () => Promise<unknown>);
    await expect(subsonicGet('getPlaylists.view')).rejects.toThrow('Not a Subsonic response');
  });

  it('gives items the screens can show', async () => {
    answer(async () => ({'subsonic-response': {status: 'ok', searchResult3: {song: [null, {id: '1', title: null, artist: null}]}}}));
    const res = await subsonicGet<any>('search3.view');
    expect(res.searchResult3.song).toEqual([{id: '1', title: '—', artist: '', album: ''}]);
  });
});

describe('Deezer with holes', () => {
  const good = {id: 1, title: 'T', duration: 1, artist: {id: 1, name: 'A'}, album: {id: 9, title: 'B', cover_medium: null}};

  it('drops tracks without a title, an artist or an album', async () => {
    answer(async () => ({data: [null, good, {...good, album: null}, {...good, artist: {id: 1, name: null}}, {...good, title: null}]}));
    const tracks = await getDeezerArtistTopTracks(1);
    expect(tracks).toEqual([good]);
    await expect(enrichTracksWithAlbumType(tracks)).resolves.toHaveLength(1);
  });

  it('survives data that is not a list, and artists without a name', async () => {
    answer(async () => ({data: null}));
    await expect(getDeezerRelatedArtists(1)).resolves.toEqual([]);
    answer(async () => ({data: [{id: 1, name: null}, {id: 2, name: 'Björk', picture_big: 'x'}]}));
    await expect(getArtistImage('bjork')).resolves.toBe('x');
  });
});

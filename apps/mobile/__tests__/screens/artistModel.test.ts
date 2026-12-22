/**
 * @file artistModel.test.ts
 * @description Tests of the artist page model: the online ranking played from the library
 *   copies, and the releases (one per title, newest first, albums or singles).
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import {isCompilation, isSingle, mergePopular, releases} from '../../src/screens/ArtistDetail/artistModel';
import type {DeezerTrack} from '../../src/api/deezer';
import type {SubsonicAlbum, SubsonicSong} from '../../src/api/types';

const track = (id: number, title: string): DeezerTrack =>
  ({id, title, duration: 200, artist: {id: 1, name: 'Angèle', picture_medium: ''}, album: {id: 9, title: 'Brol', cover_medium: ''}});
const song = (id: string, title: string) => ({id, title, artist: 'Angèle', album: 'Brol'} as SubsonicSong);
const album = (id: string, name: string, year: number, songCount: number, releaseTypes?: string[]) =>
  ({id, name, year, songCount, releaseTypes} as unknown as SubsonicAlbum);

describe('mergePopular', () => {
  it('follows the online ranking and plays the library copy when there is one', () => {
    const out = mergePopular([track(1, 'On verra'), track(2, 'Balance ton quoi'), track(3, 'Flemme')], [song('lib-7', 'Balance Ton Quoi')]);
    expect(out.map(p => p.song.id)).toEqual(['dz-track-1', 'lib-7', 'dz-track-3']);
    expect(out.map(p => p.online)).toEqual([true, false, true]);
  });

  it('keeps the library songs without a ranking', () => {
    const out = mergePopular([], [song('lib-1', 'Flou'), song('lib-2', 'Tempête')]);
    expect(out.map(p => p.song.id)).toEqual(['lib-1', 'lib-2']);
    expect(out.every(p => !p.online)).toBe(true);
  });

  it('lists a library song once, even when the ranking has it twice (a re-release)', () => {
    const out = mergePopular([track(1, 'Flou'), track(2, 'Flou')], [song('lib-1', 'Flou')]);
    expect(out.map(p => p.song.id)).toEqual(['lib-1']);
  });
});

describe('releases', () => {
  const all = [
    album('dz-album-1', 'Brol', 2018, 12, ['album']),
    album('lib-1', 'Brol', 2018, 12),
    album('dz-album-2', 'What You Want', 2026, 1, ['single']),
    album('dz-album-3', 'Instinct', 2026, 14, ['album']),
    album('dz-album-4', 'Nonante-Cinq', 2021, 12, ['album']),
    album('dz-album-5', 'Nonante-Cinq', 2022, 16, ['album']),
    album('dz-album-6', 'Best Of', 2024, 20, ['compile']),
  ];

  it('lists each title once, the library copy first, then the fullest edition, newest first', () => {
    expect(releases(all, 'all').map(a => a.id)).toEqual(['dz-album-2', 'dz-album-3', 'dz-album-6', 'dz-album-5', 'lib-1']);
  });

  it('filters albums, singles and compilations', () => {
    expect(releases(all, 'singles').map(a => a.id)).toEqual(['dz-album-2']);
    expect(releases(all, 'albums').map(a => a.id)).toEqual(['dz-album-3', 'dz-album-5', 'lib-1']);
    expect(releases(all, 'compilations').map(a => a.id)).toEqual(['dz-album-6']);
    expect(isCompilation({...all[1], isCompilation: true} as never)).toBe(true);
  });

  it('tells a single by its type, else by its size', () => {
    expect(isSingle(album('a', 'x', 2020, 2, ['EP']))).toBe(true);
    expect(isSingle(album('b', 'x', 2020, 2))).toBe(true);
    expect(isSingle(album('c', 'x', 2020, 10))).toBe(false);
  });
});

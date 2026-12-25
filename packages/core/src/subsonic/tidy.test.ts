/**
 * @file tidy.test.ts
 * @description Answers with holes: nothing a screen reads may be null, and nothing useful is lost.
 * @author DoodzProg
 * @license CC-BY-NC-4.0
 */
import { describe, expect, it } from 'vitest';
import { isArtistName, NO_NAME, tidyAnswer } from './tidy.ts';

describe('tidyAnswer', () => {
  it('leaves a complete answer as it is', () => {
    const answer = () => ({
      status: 'ok',
      album: { id: 'a', name: 'Album', artist: 'X', year: 2001, song: [{ id: '1', title: 'T', artist: 'X', album: 'Album', replayGain: { trackGain: -3 } }] },
      musonicHome: { recent: [{ id: 'b', name: 'B', artist: 'Y' }], sizes: [1, 2, 0], flag: false },
    });
    expect(tidyAnswer(answer())).toEqual(answer());
  });

  it('reads null as absent, at every depth', () => {
    const r = tidyAnswer({ starred2: null, album: { id: 'a', name: 'A', artist: 'X', coverArt: null, song: null, genres: [null, { name: null }] } });
    expect(r).toEqual({ album: { id: 'a', name: 'A', artist: 'X', genres: [{}] } });
  });

  it('drops empty entries and items without an id', () => {
    const r = tidyAnswer({ playlists: { playlist: [null, { name: 'No id' }, { id: '', name: 'Empty id' }, { id: 0, name: 'Zero' }] } });
    expect(r.playlists.playlist).toEqual([{ id: 0, name: 'Zero', songCount: 0, duration: 0 }]);
  });

  it('gives every item the texts screens rely on', () => {
    const r = tidyAnswer({
      searchResult3: { song: [{ id: '1' }, { id: '2', title: 1989, artist: null, album: 1989 }], album: [{ id: 'a', title: 'Old style' }], artist: [{ id: 'x', name: null }] },
    });
    expect(r.searchResult3).toEqual({
      song: [{ id: '1', title: NO_NAME, artist: '', album: '' }, { id: '2', title: '1989', artist: '', album: '1989' }],
      album: [{ id: 'a', title: 'Old style', name: 'Old style', artist: '' }],
      artist: [{ id: 'x', name: NO_NAME }],
    });
  });

  it('does not touch the artist or album name of a song, nor an error', () => {
    const r = tidyAnswer({ status: 'failed', error: { code: 70, message: 'x' }, song: { id: '1', title: 'T', artist: 'A', album: 'B' } });
    expect(r).toEqual({ status: 'failed', error: { code: 70, message: 'x' }, song: { id: '1', title: 'T', artist: 'A', album: 'B' } });
  });

  it('keeps the place of a playlist entry it cannot read: songs are removed by position', () => {
    const r = tidyAnswer({ playlist: { id: 'p', name: 'P', entry: [null, { title: 'No id' }, { id: '3', title: 'T', artist: 'A', album: 'B' }] } });
    expect(r.playlist.entry.map((e) => (e as { id?: string } | null)?.id)).toEqual(['missing-0', 'missing-1', '3']);
    expect(r.playlist.entry[0]).toMatchObject({ title: NO_NAME, artist: '' });
  });

  it('keeps names without an id where they are normal (credits, statistics, podcasts found)', () => {
    const r = tidyAnswer({ musonicStats: { artists: [{ name: 'A', plays: 3 }, null] }, searchPodcasts: { episode: [{ showId: 's' }] } });
    expect(r).toEqual({ musonicStats: { artists: [{ name: 'A', plays: 3 }] }, searchPodcasts: { episode: [{ showId: 's', title: NO_NAME }] } });
  });

  it('reads a lone item as a list of one, where a list is expected', () => {
    const r = tidyAnswer({
      playlists: { playlist: { id: 'p', name: 'P', songCount: 1, duration: 1 } },
      album: { id: 'a', name: 'A', artist: 'X', song: { id: '1', title: 'T', artist: 'X', album: 'A' } },
      artists: { index: { name: 'X', artist: { id: 'x', name: 'X' } } },
    });
    expect(r.playlists.playlist).toEqual([{ id: 'p', name: 'P', songCount: 1, duration: 1 }]);
    expect(r.album.song).toEqual([{ id: '1', title: 'T', artist: 'X', album: 'A' }]);
    expect(r.artists.index).toEqual([{ name: 'X', artist: [{ id: 'x', name: 'X' }] }]);
  });

  it('names what only has spaces', () => {
    expect(tidyAnswer({ song: { id: '1', title: ' ', artist: ' ' } }).song).toEqual({ id: '1', title: NO_NAME, artist: '', album: '' });
  });

  it('tells a real artist name from the one of untagged files', () => {
    expect(['Angèle', '-M-', 'Unknown Mortal Orchestra', '???'].every(isArtistName)).toBe(true);
    expect([undefined, '', ' ', NO_NAME, '[Unknown Artist]', 'Unknown Artist', 'Various Artists'].some(isArtistName)).toBe(false);
  });

  it('is quick on a large library', () => {
    const song = (i: number) => ({ id: `${i}`, title: 'T', artist: 'A', album: 'B', genres: [{ name: 'x' }], artists: [{ id: 'a', name: 'A' }], replayGain: {}, year: 1 });
    const big = { searchResult3: { song: Array.from({ length: 20000 }, (_, i) => song(i)) } };
    const start = performance.now();
    tidyAnswer(big);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

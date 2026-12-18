/**
 * @file recentPlays.test.ts
 * @description "Recently played": what a play adds, merging this device's list with the server's.
 * @author DoodzProg
 * @license CC-BY-NC-4.0
 */
import { describe, expect, it } from 'vitest';
import { describePlay, mergePlays, parseRecentPlay, playsToSend, pushPlay, type RecentPlay } from './recentPlays.ts';

const tracks = [
  { id: 's1', title: 'Hoppípolla', artist: 'Sigur Rós', album: 'Takk', coverArt: 'c1' },
  { id: 's2', title: 'Takk...', artist: 'Sigur Rós', album: 'Takk', coverArt: 'c1' },
];
const play = (kind: RecentPlay['kind'], id: string, playedAt: number, extra: Partial<RecentPlay> = {}): RecentPlay => ({ kind, id, name: id, playedAt, ...extra });

describe('describePlay', () => {
  it('names what was launched', () => {
    expect(describePlay({ type: 'album', id: 'al1' }, tracks, undefined, 5)).toEqual({ kind: 'album', id: 'al1', name: 'Takk', artist: 'Sigur Rós', coverArt: 'c1', playedAt: 5 });
    expect(describePlay({ type: 'mix', id: 'Rock' }, tracks, undefined, 5)?.name).toBe('Rock');
    expect(describePlay({ type: 'search' }, tracks, 's2', 5)).toMatchObject({ kind: 'song', id: 's2', name: 'Takk...' });
  });

  it('leaves out radios, podcasts and empty queues', () => {
    expect(describePlay({ type: 'radio', id: 's1' }, tracks, undefined, 5)).toBeNull();
    expect(describePlay({ type: 'podcast', id: 'p1' }, tracks, undefined, 5)).toBeNull();
    expect(describePlay({ type: 'album', id: 'al1' }, [], undefined, 5)).toBeNull();
  });
});

describe('mergePlays', () => {
  it('keeps one entry per launch, the latest first', () => {
    const local = [play('album', 'a', 30), play('song', 's', 10)];
    const server = [play('mix', 'Rock', 40), play('album', 'a', 20, { artist: 'X', coverArt: 'cv' })];
    const merged = mergePlays(local, server);
    expect(merged.map((p) => `${p.kind}:${p.id}`)).toEqual(['mix:Rock', 'album:a', 'song:s']);
    // The newer local launch wins, the server fills what it lacks.
    expect(merged[1]).toMatchObject({ playedAt: 30, artist: 'X', coverArt: 'cv' });
  });

  it('does not mix a song and an album with the same id', () => {
    expect(mergePlays([play('song', '1', 1)], [play('album', '1', 2)])).toHaveLength(2);
  });

  it('is capped', () => {
    const many = Array.from({ length: 30 }, (_, i) => play('song', `s${i}`, i));
    expect(mergePlays(many, [], 20)).toHaveLength(20);
    expect(mergePlays(many, [], 20)[0].id).toBe('s29');
  });
});

describe('playsToSend', () => {
  it('sends what the server lacks or has older, oldest first', () => {
    const local = [play('album', 'a', 30), play('song', 's', 10), play('mix', 'm', 5)];
    const server = [play('album', 'a', 40), play('mix', 'm', 1)];
    expect(playsToSend(local, server).map((p) => p.id)).toEqual(['m', 's']);
  });
});

describe('pushPlay', () => {
  it('moves a launch on top without duplicates', () => {
    expect(pushPlay([play('album', 'a', 1), play('song', 's', 2)], play('album', 'a', 3)).map((p) => p.id)).toEqual(['a', 's']);
  });
});

describe('parseRecentPlay', () => {
  it('reads a server entry and refuses anything else', () => {
    expect(parseRecentPlay({ kind: 'album', id: 'a', name: 'A', playedAt: 1, coverArt: 'c' })).toEqual({ kind: 'album', id: 'a', name: 'A', artist: undefined, coverArt: 'c', playedAt: 1 });
    expect(parseRecentPlay({ kind: 'podcast', id: 'a', playedAt: 1 })).toBeNull();
    expect(parseRecentPlay({ kind: 'song', id: '', playedAt: 1 })).toBeNull();
    expect(parseRecentPlay(null)).toBeNull();
  });
});

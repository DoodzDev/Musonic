/**
 * @file stats.test.ts
 * @description Tests of the listening statistics answers and recap titles.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import { describe, expect, it } from 'vitest';
import { SubsonicClient } from '../subsonic/client.ts';
import { localTimeZone, parseListeningStats, parseRecaps, recapKey, recapsOf, recapTitle, seenKey, unseenRecap } from './stats.ts';

const session = { baseUrl: 'https://music.example.com', username: 'doodz', token: 'abc', salt: 'def' };

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

const answer = {
  period: '2026-11',
  tz: 'Europe/Paris',
  from: 1793487600000,
  to: 1796079600000,
  soFar: false,
  historyStart: 1790000000000,
  totals: { plays: 42, minutes: 151, tracks: 30, artists: 12, albums: 9, days: 18 },
  topArtists: [{ id: 'ar1', name: 'Daft Punk', coverArt: 'al1', plays: 10, minutes: 40 }],
  topTracks: [{ id: 't1', title: 'Get Lucky', artist: 'Daft Punk', albumId: 'al1', coverArt: 'al1', plays: 5, minutes: 30 }],
  topAlbums: [{ id: 'al1', name: 'RAM', artist: 'Daft Punk', coverArt: 'al1', plays: 7 }],
  topGenres: [{ name: 'Electro', plays: 20, share: 0.476 }],
  hours: Array.from({ length: 24 }, (_, i) => (i === 21 ? 9 : 1)),
  weekdays: [6, 6, 6, 6, 6, 6, 6],
  days: [{ date: '2026-11-01', plays: 3 }],
  decades: [{ decade: 2010, plays: 30 }],
  unknownYearShare: 0.1,
  discoveries: { count: 2, artists: [{ id: 'ar9', name: 'M83', plays: 4 }] },
  recordDay: { date: '2026-11-14', plays: 9 },
  onRepeat: { title: 'Get Lucky', artist: 'Daft Punk', date: '2026-11-14', plays: 3 },
  topArtistCard: {
    id: 'ar1', name: 'Daft Punk', coverArt: 'al1', firstPlayedAt: 1790000000000,
    topTrack: { title: 'Get Lucky', plays: 5 }, days: 8, plays: 10, minutes: 40,
  },
  somethingNew: true,
};

describe('listening statistics', () => {
  it('reads a full answer and ignores unknown fields', () => {
    const s = parseListeningStats(answer);
    expect(s?.totals.plays).toBe(42);
    expect(s?.topArtists[0]?.name).toBe('Daft Punk');
    expect(s?.topTracks[0]?.id).toBe('t1');
    expect(s?.hours).toHaveLength(24);
    expect(s?.topArtistCard?.topTrack?.title).toBe('Get Lucky');
    expect(s?.months).toBeUndefined();
    expect(s && 'somethingNew' in s).toBe(false);
  });

  it('gives null for an answer without totals', () => {
    expect(parseListeningStats({})).toBeNull();
    expect(parseListeningStats(null)).toBeNull();
  });

  it('keeps only well-formed recaps', () => {
    expect(
      parseRecaps([
        { period: '2026', kind: 'year', plays: 105, soFar: true },
        { period: '2026-11', kind: 'month', plays: 20, soFar: false },
        { period: 'x', kind: 'week', plays: 1 },
      ]),
    ).toEqual([
      { period: '2026', kind: 'year', plays: 105, soFar: true },
      { period: '2026-11', kind: 'month', plays: 20, soFar: false },
    ]);
  });

  it('names recaps in French and English', () => {
    expect(recapTitle({ period: '2026', kind: 'year', plays: 1, soFar: true }, 'fr')).toBe('Votre année 2026, jusqu’ici');
    expect(recapTitle({ period: '2026', kind: 'year', plays: 1, soFar: false }, 'fr')).toBe('Votre année 2026');
    expect(recapTitle({ period: '2026', kind: 'year', plays: 1, soFar: true }, 'en')).toBe('Your 2026 so far');
    expect(recapTitle({ period: '2026', kind: 'year', plays: 1, soFar: false }, 'en')).toBe('Your 2026');
    expect(recapTitle({ period: '2026-11', kind: 'month', plays: 1, soFar: false }, 'fr')).toBe('Votre mois de novembre');
    expect(recapTitle({ period: '2026-04', kind: 'month', plays: 1, soFar: false }, 'fr')).toBe('Votre mois d’avril');
    expect(recapTitle({ period: '2026-11', kind: 'month', plays: 1, soFar: false }, 'en')).toBe('Your November');
  });

  it('knows the device time zone', () => {
    expect(localTimeZone()).toMatch(/\w/);
  });
});

describe('new fields of server 1.13', () => {
  it('reads the first song, the period before, artist days and album songs', () => {
    const s = parseListeningStats({
      ...answer,
      firstTrack: { title: 'Intro', artist: 'X', at: 5000 },
      previous: { plays: 3 },
      topArtists: [{ name: 'A', plays: 2, days: 2 }],
      topAlbums: [{ name: 'Al', artist: 'A', plays: 2, tracks: 1 }],
    });
    expect(s?.firstTrack).toEqual({ title: 'Intro', artist: 'X', plays: 0, at: 5000 });
    expect(s?.previous).toEqual({ plays: 3 });
    expect(s?.topArtists[0].days).toBe(2);
    expect(s?.topAlbums[0].tracks).toBe(1);
    expect(parseListeningStats({ ...answer, firstTrack: null, previous: null })?.previous).toBeNull();
  });
});

describe('recaps seen', () => {
  const year = { period: '2026', kind: 'year' as const, plays: 120, soFar: true };
  const november = { period: '2026-11', kind: 'month' as const, plays: 30, soFar: false };

  it('announces the newest recap not opened yet; a year so far and the full year apart', () => {
    expect(unseenRecap([year, november], [])).toEqual(year);
    expect(unseenRecap([year, november], [recapKey(year)])).toEqual(november);
    expect(unseenRecap([year, november], [recapKey(year), '2026-11'])).toBeNull();
    expect(unseenRecap([{ ...year, soFar: false }], [recapKey(year)])).toEqual({ ...year, soFar: false });
  });

  it('never walks back through older months: only the newest month and the newest year', () => {
    const october = { ...november, period: '2026-10' };
    const september = { ...november, period: '2026-09' };
    const lastYear = { ...year, period: '2025', soFar: false };
    const ready = [year, november, october, september, lastYear];
    expect(unseenRecap(ready, [recapKey(year), '2026-11'])).toBeNull();
    expect(unseenRecap([november, october, lastYear], ['2026-11'])).toBeNull();
  });
});

describe('recaps of an account', () => {
  const november = { period: '2026-11', kind: 'month' as const, plays: 20, soFar: false };
  const memory = { account: 'a1', available: true, recaps: [november], seen: [seenKey('a1', november), seenKey('a2', { ...november, period: '2026-10' })] };

  it('shows an account its own recaps and the ones it opened, nothing of another', () => {
    expect(recapsOf(memory, 'a1')).toEqual({ available: true, recaps: [november], seen: ['2026-11'] });
    expect(recapsOf(memory, 'a2')).toEqual({ available: null, recaps: [], seen: ['2026-10'] });
    expect(recapsOf(memory, null)).toEqual({ available: null, recaps: [], seen: [] });
  });
});

describe('client', () => {
  it('sends the period and the time zone', async () => {
    let asked = '';
    const client = new SubsonicClient(session, async (input) => {
      asked = String(input);
      return jsonResponse({ 'subsonic-response': { status: 'ok', musonicStats: answer } });
    });
    const s = await client.getListeningStats('2026-11');
    expect(s?.totals.minutes).toBe(151);
    const url = new URL(asked);
    expect(url.pathname).toMatch(/getMusonicStats/);
    expect(url.searchParams.get('period')).toBe('2026-11');
    expect(url.searchParams.get('tz')).toBe(localTimeZone());
  });

  it('sends the zone with a play counted', async () => {
    let asked = '';
    const client = new SubsonicClient(session, async (input) => {
      asked = String(input);
      return jsonResponse({ 'subsonic-response': { status: 'ok' } });
    });
    await client.scrobble('s1', { submission: true, time: 1000, tz: 'Europe/Paris' });
    expect(new URL(asked).searchParams.get('tz')).toBe('Europe/Paris');
  });

  it('answers null from a server without statistics', async () => {
    const client = new SubsonicClient(session, async () =>
      jsonResponse({ 'subsonic-response': { status: 'failed', error: { code: 0, message: 'Unknown method' } } }),
    );
    expect(await client.getRecaps()).toBeNull();
    expect(await client.getListeningStats('2026')).toBeNull();
  });

  it('lists the recaps ready', async () => {
    const client = new SubsonicClient(session, async () =>
      jsonResponse({ 'subsonic-response': { status: 'ok', musonicRecaps: { recap: [{ period: '2026-11', kind: 'month', plays: 20, soFar: false }] } } }),
    );
    expect(await client.getRecaps()).toEqual([{ period: '2026-11', kind: 'month', plays: 20, soFar: false }]);
  });
});

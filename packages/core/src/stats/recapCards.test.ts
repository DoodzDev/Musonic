/**
 * @file recapCards.test.ts
 * @description ADR-038: the cards of a recap, in their fixed order, each shown only when it
 *   has something to say (a small account gets fewer cards, never empty ones).
 * @author DoodzProg
 */

import { describe, expect, it } from 'vitest';
import { recapCards } from './recapCards.ts';
import type { ListeningStats, StatsArtist, StatsTrack } from './stats.ts';

const artist = (name: string, plays: number): StatsArtist => ({ id: name, name, plays, days: 3 });
const track = (title: string, plays: number): StatsTrack => ({ title, artist: 'X', plays });

/** A full year: every card has something to say. */
function year(): ListeningStats {
  return {
    period: '2026', tz: 'Europe/Paris', from: Date.UTC(2026, 0, 1), to: Date.UTC(2027, 0, 1), soFar: false,
    historyStart: Date.UTC(2025, 5, 1),
    totals: { plays: 400, minutes: 1300, tracks: 120, artists: 40, albums: 30, days: 150 },
    topArtists: [artist('A', 90), artist('B', 50), artist('C', 30), artist('D', 20), artist('E', 10), artist('F', 5)],
    topTracks: [track('t1', 30), track('t2', 20), track('t3', 10), track('t4', 5), track('t5', 4), track('t6', 3)],
    topAlbums: [
      { name: 'al1', artist: 'A', plays: 40, tracks: 9 },
      { name: 'al2', artist: 'B', plays: 30, tracks: 4 },
      { name: 'al3', artist: 'C', plays: 20, tracks: 2 },
    ],
    topGenres: [
      { name: 'Electro', plays: 100, share: 0.5 }, { name: 'Rock', plays: 50, share: 0.25 }, { name: 'Jazz', plays: 20, share: 0.1 },
      { name: 'Pop', plays: 10, share: 0.05 }, { name: 'Folk', plays: 10, share: 0.05 },
    ],
    hours: Array.from({ length: 24 }, (_, h) => (h === 21 ? 50 : 5)),
    weekdays: [1, 2, 3, 4, 5, 6, 7],
    months: [10, 20, 30, 40, 50, 60, 70, 40, 30, 20, 20, 10],
    monthlyTopArtists: [{ month: '2026-01', artist: artist('A', 5) }, { month: '2026-02', artist: artist('B', 8) }],
    decades: [{ decade: 1990, plays: 100 }, { decade: 2010, plays: 280 }],
    unknownYearShare: 0.05,
    discoveries: { count: 12, artists: [artist('C', 30)] },
    recordDay: { date: '2026-07-14', plays: 40 },
    onRepeat: null,
    topArtistCard: { id: 'A', name: 'A', firstPlayedAt: Date.UTC(2025, 8, 1), topTrack: { title: 't1', plays: 30 }, days: 60, plays: 90, minutes: 300 },
    firstTrack: { title: 'Intro', artist: 'A', plays: 1, at: Date.UTC(2026, 0, 1, 0, 5) },
    previous: { plays: 300 },
  };
}

/** A month with few plays, the first of the account's history. */
function smallMonth(): ListeningStats {
  return {
    ...year(),
    period: '2026-11', from: Date.UTC(2026, 10, 1), to: Date.UTC(2026, 11, 1),
    historyStart: Date.UTC(2026, 10, 8),
    totals: { plays: 22, minutes: 70, tracks: 15, artists: 2, albums: 3, days: 6 },
    topArtists: [artist('A', 15), artist('B', 7)],
    topTracks: [track('t1', 4), track('t2', 3)],
    topGenres: [],
    months: undefined,
    monthlyTopArtists: undefined,
    discoveries: { count: 2, artists: [artist('A', 15), artist('B', 7)] },
    previous: { plays: 0 },
  };
}

const kinds = (s: ListeningStats, k: 'month' | 'year') => recapCards(s, k).map((c) => c.type);

describe('recapCards', () => {
  it('lays a full year out in the order fixed by ADR-038', () => {
    expect(kinds(year(), 'year')).toEqual([
      'intro', 'totals', 'genres', 'artistCard', 'topArtists', 'topTracks', 'topAlbums', 'months', 'rhythm', 'decades', 'discoveries', 'summary',
    ]);
  });

  it('keeps 5 of each top for a year, 3 genres for a month', () => {
    const cards = recapCards(year(), 'year');
    const top = cards.find((c) => c.type === 'topArtists');
    expect(top?.type === 'topArtists' && top.artists.length).toBe(5);
    const genres = recapCards({ ...year(), period: '2026-11' }, 'month').find((c) => c.type === 'genres');
    expect(genres?.type === 'genres' && genres.genres.map((g) => g.name)).toEqual(['Electro', 'Rock', 'Jazz']);
  });

  it('lays a full month out in its own order, with the change from last month', () => {
    const s = { ...year(), period: '2026-11', totals: { ...year().totals, plays: 360 } };
    expect(kinds(s, 'month')).toEqual(['totals', 'topOne', 'genres', 'discoveries', 'rhythm', 'summary']);
    const rhythm = recapCards(s, 'month').find((c) => c.type === 'rhythm');
    expect(rhythm?.type === 'rhythm' && rhythm.change).toBe(20);
    expect(rhythm?.type === 'rhythm' && rhythm.moment).toBe('evening');
  });

  it('gives a small first month fewer cards, never an empty one', () => {
    expect(kinds(smallMonth(), 'month')).toEqual(['totals', 'topOne', 'rhythm', 'summary']);
    const rhythm = recapCards(smallMonth(), 'month').find((c) => c.type === 'rhythm');
    // Last month had too few plays: no "+x %".
    expect(rhythm?.type === 'rhythm' && rhythm.change).toBeNull();
  });

  it('skips decades when too many years are unknown, and a year without its first song opens on totals', () => {
    const s = { ...year(), unknownYearShare: 0.4, firstTrack: null };
    const types = kinds(s, 'year');
    expect(types).not.toContain('decades');
    expect(types[0]).toBe('intro');
    const intro = recapCards(s, 'year')[0];
    expect(intro.type === 'intro' && intro.firstTrack).toBeNull();
  });

  it('has nothing to show without plays', () => {
    expect(recapCards({ ...year(), totals: { ...year().totals, plays: 0 } }, 'year')).toEqual([]);
  });
});

describe('recapText', () => {
  it('says the change and the month in each language', async () => {
    const { recapText } = await import('./recapText.ts');
    expect(recapText('fr').change(20, 'month')).toBe('+20 % d’écoutes par rapport au mois d’avant');
    expect(recapText('en').change(-5, 'year')).toBe('-5% plays from the year before');
    expect(recapText('fr').month('2026-04')).toBe('avril');
    expect(recapText('fr').newArtists(1)).toBe('1 nouvel artiste dans Musonic');
    expect(recapText('fr').hours(13914)).toBe('soit 232 heures');
    expect(recapText('en').hours(13914)).toBe('that’s 232 hours');
    expect(recapText('fr').hours(50)).toBe('soit 1 heure');
    expect(recapText('fr').hours(20)).toBe('');
    expect(recapText('fr').hoursShort(13914)).toBe('≈ 232 h');
    expect(recapText('en').hoursShort(20)).toBe('');
    expect(recapText('en').firstSongAt(Date.UTC(2026, 0, 1, 0, 5), 'Europe/Paris')).toMatch(/January 1.*01:05/);
  });
});

describe('recapCardDuration', () => {
  it('gives about 5 s to a card, more to the ones with a list to read', async () => {
    const { recapCardDuration } = await import('./recapCards.ts');
    const cards = recapCards(year(), 'year');
    const of = (type: string) => recapCardDuration(cards.find((c) => c.type === type)!);
    expect(of('totals')).toBe(5000);
    expect(of('intro')).toBe(5000);
    expect(of('topArtists')).toBe(8000);
    expect(of('months')).toBe(8000);
    expect(of('summary')).toBe(8000);
  });
});

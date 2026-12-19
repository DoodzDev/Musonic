/**
 * @file recapCards.ts
 * @description The cards of a month or year recap (ADR-038), in their fixed order. Each card
 *   is shown only when it has something meaningful to say, so an account with few plays gets
 *   fewer cards, never empty ones. Texts stay in each app; this only decides what is shown.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import { listeningMoment } from './periods.ts';
import type { ListeningStats, StatsAlbum, StatsArtist, StatsGenre, StatsTrack } from './stats.ts';

export type RecapKind = 'month' | 'year';

export type RecapCard =
  /** A year opens on its first song, when known. */
  | { type: 'intro'; firstTrack: ListeningStats['firstTrack'] }
  | { type: 'totals'; totals: ListeningStats['totals'] }
  /** A month: its top artist and top song. */
  | { type: 'topOne'; artist: StatsArtist; track: StatsTrack | null }
  | { type: 'genres'; genres: StatsGenre[] }
  | { type: 'artistCard'; card: NonNullable<ListeningStats['topArtistCard']> }
  | { type: 'topArtists'; artists: StatsArtist[] }
  | { type: 'topTracks'; tracks: StatsTrack[] }
  | { type: 'topAlbums'; albums: StatsAlbum[] }
  | { type: 'months'; months: number[]; leaders: NonNullable<ListeningStats['monthlyTopArtists']> }
  /** `change`: percent from the period before, only when both have enough plays. */
  | {
      type: 'rhythm';
      hours: number[];
      moment: ReturnType<typeof listeningMoment>;
      recordDay: ListeningStats['recordDay'];
      change: number | null;
    }
  | { type: 'decades'; decades: ListeningStats['decades'] }
  | { type: 'discoveries'; count: number; artists: StatsArtist[] }
  /** The one card made to be shared: the essentials on one image. */
  | { type: 'summary'; stats: ListeningStats };

/** Entries in each top of a recap. */
const TOP = 5;
const MONTH_GENRES = 3;
/** A top list needs this many entries to tell something. */
const TOP_MIN = 3;
/** Under this many plays in either period, "+100 %" from 2 to 4 means nothing. */
const CHANGE_MIN = 20;
/** Decades are shown when at most this share of plays has no known year. */
const UNKNOWN_YEARS_MAX = 0.2;

export function recapCards(stats: ListeningStats, kind: RecapKind): RecapCard[] {
  if (stats.totals.plays === 0) return [];
  const year = kind === 'year';
  const cards: RecapCard[] = [];
  const genres = stats.topGenres.slice(0, year ? TOP : MONTH_GENRES);
  const genresCard: RecapCard | null = genres.length > 0 ? { type: 'genres', genres } : null;
  // In the first period of the history every artist is new: no "discoveries" there.
  const discoveries: RecapCard | null =
    stats.discoveries.count > 0 && stats.historyStart !== null && stats.historyStart < stats.from
      ? { type: 'discoveries', count: stats.discoveries.count, artists: stats.discoveries.artists.slice(0, TOP) }
      : null;
  const before = stats.previous?.plays ?? 0;
  const rhythm: RecapCard = {
    type: 'rhythm',
    hours: stats.hours,
    moment: listeningMoment(stats.hours),
    recordDay: stats.recordDay,
    change: before >= CHANGE_MIN && stats.totals.plays >= CHANGE_MIN ? Math.round(((stats.totals.plays - before) / before) * 100) : null,
  };

  if (year) {
    cards.push({ type: 'intro', firstTrack: stats.firstTrack });
    cards.push({ type: 'totals', totals: stats.totals });
    if (genresCard) cards.push(genresCard);
    if (stats.topArtistCard) cards.push({ type: 'artistCard', card: stats.topArtistCard });
    if (stats.topArtists.length >= TOP_MIN) cards.push({ type: 'topArtists', artists: stats.topArtists.slice(0, TOP) });
    if (stats.topTracks.length >= TOP_MIN) cards.push({ type: 'topTracks', tracks: stats.topTracks.slice(0, TOP) });
    if (stats.topAlbums.length >= TOP_MIN) cards.push({ type: 'topAlbums', albums: stats.topAlbums.slice(0, TOP) });
    const months = stats.months ?? [];
    if (months.filter((n) => n > 0).length >= 2) {
      cards.push({ type: 'months', months, leaders: stats.monthlyTopArtists ?? [] });
    }
    cards.push(rhythm);
    if (stats.decades.length > 0 && stats.unknownYearShare <= UNKNOWN_YEARS_MAX) {
      cards.push({ type: 'decades', decades: stats.decades });
    }
    if (discoveries) cards.push(discoveries);
  } else {
    cards.push({ type: 'totals', totals: stats.totals });
    const artist = stats.topArtists[0];
    if (artist) cards.push({ type: 'topOne', artist, track: stats.topTracks[0] ?? null });
    if (genresCard) cards.push(genresCard);
    if (discoveries) cards.push(discoveries);
    cards.push(rhythm);
  }
  cards.push({ type: 'summary', stats });
  return cards;
}

/** A card's time on screen before the next one (ADR-038: ~5 s); paused while held. */
const SHORT_MS = 5000;
/** Cards with a list to read stay longer. */
const LONG_MS = 8000;
const LISTS: RecapCard['type'][] = ['topArtists', 'topTracks', 'topAlbums', 'months', 'discoveries', 'summary'];

export function recapCardDuration(card: RecapCard): number {
  return LISTS.includes(card.type) ? LONG_MS : SHORT_MS;
}

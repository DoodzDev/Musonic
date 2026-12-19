/**
 * @file recapText.ts
 * @description Texts of the recap cards (ADR-038), French and English, shared by the app and
 *   the web player so both tell the same story. Minutes are always said to be an estimate:
 *   they add up the length of the songs heard, not the time actually played.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import { monthName } from './periods.ts';
import type { RecapKind } from './recapCards.ts';

type Moment = 'morning' | 'afternoon' | 'evening' | 'night';

export type RecapText = {
  close: string;
  /** The announcement on the home screen. */
  ready: string;
  dismiss: string;
  previous: string;
  next: string;
  share: string;
  saved: string;
  shareFailed: string;
  loading: string;
  error: string;
  retry: string;
  cardOf: (n: number, total: number) => string;
  firstSong: string;
  firstSongAt: (ms: number, tz: string) => string;
  minutes: string;
  minutesNote: string;
  plays: string;
  tracks: string;
  artists: string;
  days: string;
  artistOfMonth: string;
  trackOfMonth: string;
  playsCount: (n: number) => string;
  genres: string;
  topArtist: string;
  firstPlayed: (ms: number, tz: string) => string;
  favouriteSong: string;
  daysCount: (n: number) => string;
  minutesCount: (n: number) => string;
  /** The minutes in hours, rounded (empty under half an hour). */
  hours: (minutes: number) => string;
  /** The same, short, for a small figure: « ≈ 232 h ». */
  hoursShort: (minutes: number) => string;
  topArtists: string;
  topTracks: string;
  topAlbums: string;
  albumSongs: (n: number) => string;
  months: string;
  month: (period: string) => string;
  rhythm: string;
  moment: Record<Moment, string>;
  recordDay: (date: string, plays: number) => string;
  change: (pct: number, kind: RecapKind) => string;
  decades: string;
  discoveries: string;
  newArtists: (n: number) => string;
  summary: string;
  topGenre: string;
};

const number = (n: number, locale: string) => n.toLocaleString(locale);

/** `ms` as a date in `tz`; a bad zone falls back to the device's. */
function date(ms: number, tz: string, locale: string, withTime: boolean): string {
  const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : { year: 'numeric' }) };
  try {
    return new Date(ms).toLocaleString(locale, { ...options, timeZone: tz });
  } catch {
    return new Date(ms).toLocaleString(locale, options);
  }
}

/** A `YYYY-MM-DD` day, said in full. */
function day(text: string, locale: string): string {
  const [y, m, d] = text.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

const fr: RecapText = {
  close: 'Fermer',
  ready: 'Votre récap est prêt',
  dismiss: 'Masquer',
  previous: 'Carte précédente',
  next: 'Carte suivante',
  share: 'Partager',
  saved: 'Image prête',
  shareFailed: 'Le partage n’a pas abouti.',
  loading: 'Préparation de votre récap…',
  error: 'Impossible de charger ce récap.',
  retry: 'Réessayer',
  cardOf: (n, total) => `Carte ${n} sur ${total}`,
  firstSong: 'Tout a commencé avec',
  firstSongAt: (ms, tz) => `le ${date(ms, tz, 'fr-FR', true)}`,
  minutes: 'minutes de musique',
  minutesNote: 'Estimation : la durée des titres écoutés.',
  plays: 'écoutes',
  tracks: 'titres différents',
  artists: 'artistes',
  days: 'jours d’écoute',
  artistOfMonth: 'Votre artiste du mois',
  trackOfMonth: 'Votre titre du mois',
  playsCount: (n) => `${number(n, 'fr-FR')} écoute${n > 1 ? 's' : ''}`,
  genres: 'Vos styles',
  topArtist: 'Votre artiste n° 1',
  firstPlayed: (ms, tz) => `Première écoute le ${date(ms, tz, 'fr-FR', false)}`,
  favouriteSong: 'Titre favori',
  daysCount: (n) => `${number(n, 'fr-FR')} jour${n > 1 ? 's' : ''}`,
  minutesCount: (n) => `${number(n, 'fr-FR')} min`,
  hours: (m) => {
    const h = Math.round(m / 60);
    return h < 1 ? '' : `soit ${number(h, 'fr-FR')} heure${h > 1 ? 's' : ''}`;
  },
  hoursShort: (m) => (Math.round(m / 60) < 1 ? '' : `≈ ${number(Math.round(m / 60), 'fr-FR')} h`),
  topArtists: 'Vos artistes',
  topTracks: 'Vos titres',
  topAlbums: 'Vos albums',
  albumSongs: (n) => `${n} titre${n > 1 ? 's' : ''} différent${n > 1 ? 's' : ''}`,
  months: 'Votre année, mois par mois',
  month: (period) => monthName(period, 'fr'),
  rhythm: 'Votre rythme',
  moment: { morning: 'Plutôt le matin', afternoon: 'Plutôt l’après-midi', evening: 'Plutôt le soir', night: 'Plutôt la nuit' },
  recordDay: (d, plays) => `Jour record : ${day(d, 'fr-FR')}, ${plays} écoutes`,
  change: (pct, kind) => `${pct > 0 ? '+' : ''}${pct} % d’écoutes par rapport ${kind === 'year' ? 'à l’année' : 'au mois'} d’avant`,
  decades: 'Vos décennies',
  discoveries: 'Vos découvertes',
  newArtists: (n) => `${n} nouvel${n > 1 ? 's' : ''} artiste${n > 1 ? 's' : ''} dans Musonic`,
  summary: 'En bref',
  topGenre: 'Style n° 1',
};

const en: RecapText = {
  close: 'Close',
  ready: 'Your recap is ready',
  dismiss: 'Hide',
  previous: 'Previous card',
  next: 'Next card',
  share: 'Share',
  saved: 'Image ready',
  shareFailed: 'Sharing did not work.',
  loading: 'Getting your recap ready…',
  error: 'Could not load this recap.',
  retry: 'Try again',
  cardOf: (n, total) => `Card ${n} of ${total}`,
  firstSong: 'It all started with',
  firstSongAt: (ms, tz) => `on ${date(ms, tz, 'en-US', true)}`,
  minutes: 'minutes of music',
  minutesNote: 'An estimate: the length of the songs heard.',
  plays: 'plays',
  tracks: 'different songs',
  artists: 'artists',
  days: 'listening days',
  artistOfMonth: 'Your artist of the month',
  trackOfMonth: 'Your song of the month',
  playsCount: (n) => `${number(n, 'en-US')} play${n !== 1 ? 's' : ''}`,
  genres: 'Your genres',
  topArtist: 'Your top artist',
  firstPlayed: (ms, tz) => `First played on ${date(ms, tz, 'en-US', false)}`,
  favouriteSong: 'Favourite song',
  daysCount: (n) => `${number(n, 'en-US')} day${n !== 1 ? 's' : ''}`,
  minutesCount: (n) => `${number(n, 'en-US')} min`,
  hours: (m) => {
    const h = Math.round(m / 60);
    return h < 1 ? '' : `that’s ${number(h, 'en-US')} hour${h > 1 ? 's' : ''}`;
  },
  hoursShort: (m) => (Math.round(m / 60) < 1 ? '' : `≈ ${number(Math.round(m / 60), 'en-US')} h`),
  topArtists: 'Your artists',
  topTracks: 'Your songs',
  topAlbums: 'Your albums',
  albumSongs: (n) => `${n} different song${n !== 1 ? 's' : ''}`,
  months: 'Your year, month by month',
  month: (period) => monthName(period, 'en'),
  rhythm: 'Your rhythm',
  moment: { morning: 'Mostly in the morning', afternoon: 'Mostly in the afternoon', evening: 'Mostly in the evening', night: 'Mostly at night' },
  recordDay: (d, plays) => `Record day: ${day(d, 'en-US')}, ${plays} plays`,
  change: (pct, kind) => `${pct > 0 ? '+' : ''}${pct}% plays from the ${kind === 'year' ? 'year' : 'month'} before`,
  decades: 'Your decades',
  discoveries: 'Your discoveries',
  newArtists: (n) => `${n} new artist${n !== 1 ? 's' : ''} in Musonic`,
  summary: 'In short',
  topGenre: 'Top genre',
};

export function recapText(locale: 'fr' | 'en'): RecapText {
  return locale === 'fr' ? fr : en;
}

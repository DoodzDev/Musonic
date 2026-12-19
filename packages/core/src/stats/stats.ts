/**
 * @file stats.ts
 * @description Listening statistics and recaps (ADR-038, issue #28): the answers of Musonic
 *   Server's `getMusonicStats` and `getMusonicRecaps`, read defensively, and the names of the
 *   recaps. The server counts in the time zone the device sends.
 * @author DoodzProg
 * @version 1.1.0
 * @license CC-BY-NC-4.0
 */

import { monthName } from './periods.ts';

export * from './periods.ts';
export * from './recapCards.ts';
export * from './recapText.ts';

/** `days`: days with a play of the artist (top artists only). */
export type StatsArtist = { id?: string; name: string; coverArt?: string; plays: number; minutes?: number; days?: number };
export type StatsTrack = { id?: string; title: string; artist: string; albumId?: string; coverArt?: string; plays: number; minutes?: number };
/** `tracks`: different songs of the album heard in the period. */
export type StatsAlbum = { id?: string; name: string; artist: string; coverArt?: string; plays: number; tracks?: number };
export type StatsGenre = { name: string; plays: number; share: number };

export type ListeningStats = {
  /** `2026-11`, `2026` or `all`. */
  period: string;
  tz: string;
  /** Milliseconds since 1970; `to` excluded. */
  from: number;
  to: number;
  /** The period is not over: counted up to now. */
  soFar: boolean;
  /** First play of the account, milliseconds; null without any. */
  historyStart: number | null;
  totals: { plays: number; minutes: number; tracks: number; artists: number; albums: number; days: number };
  topArtists: StatsArtist[];
  topTracks: StatsTrack[];
  topAlbums: StatsAlbum[];
  topGenres: StatsGenre[];
  /** 24 values, local hours. */
  hours: number[];
  /** 7 values, Monday first. */
  weekdays: number[];
  /** A month: each of its days. */
  days?: { date: string; plays: number }[];
  /** A year: 12 values. */
  months?: number[];
  /** A year: the top artist of each month that has plays. */
  monthlyTopArtists?: { month: string; artist: StatsArtist }[];
  decades: { decade: number; plays: number }[];
  unknownYearShare: number;
  discoveries: { count: number; artists: StatsArtist[] };
  recordDay: { date: string; plays: number } | null;
  onRepeat: { title: string; artist: string; coverArt?: string; date: string; plays: number } | null;
  topArtistCard: {
    id?: string;
    name: string;
    coverArt?: string;
    firstPlayedAt: number;
    topTrack: { title: string; plays: number } | null;
    days: number;
    plays: number;
    minutes: number;
  } | null;
  /** First song heard in the period (`at` in milliseconds). */
  firstTrack: (StatsTrack & { at: number }) | null;
  /** Plays of the month or year before; null for all time. */
  previous: { plays: number } | null;
};

export type RecapEntry = { period: string; kind: 'month' | 'year'; plays: number; soFar: boolean };

type Raw = Record<string, unknown>;

const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const optStr = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
const list = <T>(v: unknown, read: (o: Raw) => T | null): T[] =>
  Array.isArray(v) ? v.flatMap((o) => (isObject(o) ? (read(o) ?? []) : [])) : [];
const numbers = (v: unknown): number[] => (Array.isArray(v) ? v.map(num) : []);

/** Copies only the keys that are set, so absent ones stay absent. */
function defined<T extends Raw>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

function readArtist(o: Raw): StatsArtist | null {
  if (!str(o.name)) return null;
  return defined({
    id: optStr(o.id), name: str(o.name), coverArt: optStr(o.coverArt), plays: num(o.plays),
    minutes: typeof o.minutes === 'number' ? o.minutes : undefined, days: typeof o.days === 'number' ? o.days : undefined,
  });
}

function readTrack(o: Raw): StatsTrack | null {
  if (!str(o.title)) return null;
  return defined({
    id: optStr(o.id), title: str(o.title), artist: str(o.artist), albumId: optStr(o.albumId), coverArt: optStr(o.coverArt),
    plays: num(o.plays), minutes: typeof o.minutes === 'number' ? o.minutes : undefined,
  });
}

/** Reads a `musonicStats` answer; null when it is not one. */
export function parseListeningStats(raw: unknown): ListeningStats | null {
  if (!isObject(raw) || !isObject(raw.totals)) return null;
  const t = raw.totals;
  const card = isObject(raw.topArtistCard) ? raw.topArtistCard : null;
  const record = isObject(raw.recordDay) ? raw.recordDay : null;
  const repeat = isObject(raw.onRepeat) ? raw.onRepeat : null;
  const discoveries = isObject(raw.discoveries) ? raw.discoveries : {};
  const first = isObject(raw.firstTrack) ? readTrack(raw.firstTrack) : null;
  const firstAt = isObject(raw.firstTrack) ? num(raw.firstTrack.at) : 0;
  const stats: ListeningStats = {
    period: str(raw.period),
    tz: str(raw.tz) || 'UTC',
    from: num(raw.from),
    to: num(raw.to),
    soFar: raw.soFar === true,
    historyStart: typeof raw.historyStart === 'number' ? raw.historyStart : null,
    totals: { plays: num(t.plays), minutes: num(t.minutes), tracks: num(t.tracks), artists: num(t.artists), albums: num(t.albums), days: num(t.days) },
    topArtists: list(raw.topArtists, readArtist),
    topTracks: list(raw.topTracks, readTrack),
    topAlbums: list(raw.topAlbums, (o) =>
      str(o.name)
        ? defined({ id: optStr(o.id), name: str(o.name), artist: str(o.artist), coverArt: optStr(o.coverArt), plays: num(o.plays), tracks: typeof o.tracks === 'number' ? o.tracks : undefined })
        : null,
    ),
    topGenres: list(raw.topGenres, (o) => (str(o.name) ? { name: str(o.name), plays: num(o.plays), share: num(o.share) } : null)),
    hours: numbers(raw.hours),
    weekdays: numbers(raw.weekdays),
    decades: list(raw.decades, (o) => ({ decade: num(o.decade), plays: num(o.plays) })),
    unknownYearShare: num(raw.unknownYearShare),
    discoveries: { count: num(discoveries.count), artists: list(discoveries.artists, readArtist) },
    recordDay: record && str(record.date) ? { date: str(record.date), plays: num(record.plays) } : null,
    onRepeat: repeat && str(repeat.title)
      ? defined({ title: str(repeat.title), artist: str(repeat.artist), coverArt: optStr(repeat.coverArt), date: str(repeat.date), plays: num(repeat.plays) })
      : null,
    topArtistCard: card && str(card.name)
      ? defined({
          id: optStr(card.id), name: str(card.name), coverArt: optStr(card.coverArt), firstPlayedAt: num(card.firstPlayedAt),
          topTrack: isObject(card.topTrack) && str(card.topTrack.title) ? { title: str(card.topTrack.title), plays: num(card.topTrack.plays) } : null,
          days: num(card.days), plays: num(card.plays), minutes: num(card.minutes),
        })
      : null,
    firstTrack: first ? { ...first, at: firstAt } : null,
    previous: isObject(raw.previous) ? { plays: num(raw.previous.plays) } : null,
  };
  if (Array.isArray(raw.days)) stats.days = list(raw.days, (o) => (str(o.date) ? { date: str(o.date), plays: num(o.plays) } : null));
  if (Array.isArray(raw.months)) stats.months = numbers(raw.months);
  if (Array.isArray(raw.monthlyTopArtists)) {
    stats.monthlyTopArtists = list(raw.monthlyTopArtists, (o) => {
      const artist = isObject(o.artist) ? readArtist(o.artist) : null;
      return artist && str(o.month) ? { month: str(o.month), artist } : null;
    });
  }
  return stats;
}

/** Reads the `recap` list of a `musonicRecaps` answer. */
export function parseRecaps(raw: unknown): RecapEntry[] {
  return list(raw, (o) => {
    const kind = o.kind === 'month' || o.kind === 'year' ? o.kind : null;
    const period = str(o.period);
    const shape = kind === 'year' ? /^\d{4}$/ : /^\d{4}-\d{2}$/;
    if (!kind || !shape.test(period)) return null;
    return { period, kind, plays: num(o.plays), soFar: o.soFar === true };
  });
}

/** The device's IANA time zone (`Europe/Paris`), UTC when it cannot tell. */
export function localTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Title of a recap: « Votre année 2026, jusqu'ici », « Votre mois de novembre »… */
export function recapTitle(entry: RecapEntry, locale: 'fr' | 'en'): string {
  if (entry.kind === 'year') {
    if (locale === 'fr') return entry.soFar ? `Votre année ${entry.period}, jusqu’ici` : `Votre année ${entry.period}`;
    return entry.soFar ? `Your ${entry.period} so far` : `Your ${entry.period}`;
  }
  const name = monthName(entry.period, locale);
  if (locale === 'en') return `Your ${name}`;
  return /^[aeiouéè]/.test(name) ? `Votre mois d’${name}` : `Votre mois de ${name}`;
}

/** Key of a recap once opened: a year "so far" and the complete year are announced apart. */
export const recapKey = (entry: RecapEntry): string => (entry.soFar ? `${entry.period}:soFar` : entry.period);

/** The newest recap not opened yet on this device, if any. */
export function unseenRecap(recaps: RecapEntry[], seen: string[]): RecapEntry | null {
  // Only the newest month and the year it belongs to (or the one after) are announced: older
  // recaps stay in Statistics, the banner never walks back through them one by one.
  const month = recaps.find((r) => r.kind === 'month');
  const year = recaps.find((r) => r.kind === 'year' && (!month || r.period >= month.period.slice(0, 4)));
  return recaps.find((r) => (r === month || r === year) && !seen.includes(recapKey(r))) ?? null;
}

/** What a device remembers of recaps: for one account at a time, opened ones for all. */
export type RecapsMemory = { account: string | null; available: boolean | null; recaps: RecapEntry[]; seen: string[] };

/** Key of a recap opened by `account`: another account on the device still gets it announced. */
export const seenKey = (account: string | null, entry: RecapEntry): string => `${account}|${recapKey(entry)}`;

const NO_RECAPS: RecapEntry[] = [];

/** What `account` may see: its own recaps (never another account's) and the ones it opened. */
export function recapsOf(memory: RecapsMemory, account: string | null): { available: boolean | null; recaps: RecapEntry[]; seen: string[] } {
  const own = account !== null && memory.account === account;
  const prefix = `${account}|`;
  return {
    available: own ? memory.available : null,
    recaps: own ? memory.recaps : NO_RECAPS,
    seen: account === null ? [] : memory.seen.filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)),
  };
}

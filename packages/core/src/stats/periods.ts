/**
 * @file periods.ts
 * @description The period picker of the statistics screen (ADR-038): the current month or
 *   year in the device's zone, moving back and forth between the first play and today, the
 *   period's name, and the time of day one listens most.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

export type PeriodKind = 'month' | 'year' | 'all';
export type ListeningMoment = 'morning' | 'afternoon' | 'evening' | 'night';

const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Name of a month (`2026-11` → `novembre` / `November`). */
export function monthName(period: string, locale: 'fr' | 'en'): string {
  const m = Number(period.slice(5, 7)) - 1;
  return (locale === 'fr' ? MONTHS_FR : MONTHS_EN)[m] ?? period;
}

/** Year and month (1-12) of `ms` in the zone `tz`. */
function yearMonth(ms: number, tz: string): [number, number] {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit' }).formatToParts(ms);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return [get('year'), get('month')];
}

const monthText = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;

/** The period of `kind` that contains `now`. */
export function currentPeriod(kind: PeriodKind, now: number, tz: string): string {
  if (kind === 'all') return 'all';
  const [y, m] = yearMonth(now, tz);
  return kind === 'year' ? String(y) : monthText(y, m);
}

/** The month or year `delta` steps away; `all` stays. */
export function shiftPeriod(period: string, delta: number): string {
  if (/^\d{4}$/.test(period)) return String(Number(period) + delta);
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) return period;
  const index = Number(m[1]) * 12 + Number(m[2]) - 1 + delta;
  return monthText(Math.floor(index / 12), (index % 12) + 1);
}

/** Months since year 0, comparable; a year counts as its last month going back, its first going forth. */
function rank(period: string, edge: 'first' | 'last'): number {
  if (/^\d{4}$/.test(period)) return Number(period) * 12 + (edge === 'first' ? 0 : 11);
  const [y, m] = period.split('-').map(Number);
  return y * 12 + m - 1;
}

/** Whether the period `delta` steps away has days between the first play and now. */
export function canShift(period: string, delta: number, historyStart: number | null, now: number, tz: string): boolean {
  if (period === 'all' || historyStart === null) return false;
  const next = shiftPeriod(period, delta);
  const [sy, sm] = yearMonth(historyStart, tz);
  const [ny, nm] = yearMonth(now, tz);
  return rank(next, 'last') >= sy * 12 + sm - 1 && rank(next, 'first') <= ny * 12 + nm - 1;
}

/** `Novembre 2026`, `2026`, `Depuis toujours`. */
export function periodLabel(period: string, locale: 'fr' | 'en'): string {
  if (period === 'all') return locale === 'fr' ? 'Depuis toujours' : 'All time';
  if (/^\d{4}$/.test(period)) return period;
  const name = monthName(period, locale);
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${period.slice(0, 4)}`;
}

const MOMENTS: [ListeningMoment, number[]][] = [
  ['morning', [5, 6, 7, 8, 9, 10, 11]],
  ['afternoon', [12, 13, 14, 15, 16, 17]],
  ['evening', [18, 19, 20, 21, 22]],
  ['night', [23, 0, 1, 2, 3, 4]],
];

/** The part of the day with the most plays (24 local hours); null without plays. */
export function listeningMoment(hours: number[]): ListeningMoment | null {
  let best: ListeningMoment | null = null;
  let most = 0;
  for (const [moment, span] of MOMENTS) {
    const plays = span.reduce((sum, h) => sum + (hours[h] ?? 0), 0);
    if (plays > most) {
      most = plays;
      best = moment;
    }
  }
  return best;
}

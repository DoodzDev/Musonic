/**
 * @file periods.test.ts
 * @description Tests of the period picker of the statistics screen.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import { describe, expect, it } from 'vitest';
import { canShift, currentPeriod, listeningMoment, periodLabel, shiftPeriod } from './periods.ts';

// 19 December 2026, 13:00 in Paris.
const NOW = Date.UTC(2026, 11, 19, 12);
const PARIS = 'Europe/Paris';

describe('periods', () => {
  it('starts on the current month or year, in the device zone', () => {
    expect(currentPeriod('month', NOW, PARIS)).toBe('2026-12');
    expect(currentPeriod('year', NOW, PARIS)).toBe('2026');
    expect(currentPeriod('all', NOW, PARIS)).toBe('all');
    // 31 December 23:30 UTC is already January in Paris.
    expect(currentPeriod('month', Date.UTC(2026, 11, 31, 23, 30), PARIS)).toBe('2027-01');
  });

  it('moves a month or a year back and forth', () => {
    expect(shiftPeriod('2026-12', 1)).toBe('2027-01');
    expect(shiftPeriod('2026-01', -1)).toBe('2025-12');
    expect(shiftPeriod('2026', -1)).toBe('2025');
    expect(shiftPeriod('all', -1)).toBe('all');
  });

  it('stays between the first play and today', () => {
    const start = Date.UTC(2026, 10, 14);
    expect(canShift('2026-12', 1, start, NOW, PARIS)).toBe(false);
    expect(canShift('2026-12', -1, start, NOW, PARIS)).toBe(true);
    expect(canShift('2026-11', -1, start, NOW, PARIS)).toBe(false);
    expect(canShift('2026', -1, start, NOW, PARIS)).toBe(false);
    expect(canShift('2026-12', -1, null, NOW, PARIS)).toBe(false);
    expect(canShift('all', -1, start, NOW, PARIS)).toBe(false);
  });

  it('names the period', () => {
    expect(periodLabel('2026-11', 'fr')).toBe('Novembre 2026');
    expect(periodLabel('2026-11', 'en')).toBe('November 2026');
    expect(periodLabel('2026', 'fr')).toBe('2026');
    expect(periodLabel('all', 'fr')).toBe('Depuis toujours');
    expect(periodLabel('all', 'en')).toBe('All time');
  });

  it('tells the time of day one listens most', () => {
    const hours = (peak: number) => Array.from({ length: 24 }, (_, h) => (h === peak ? 10 : 1));
    expect(listeningMoment(hours(8))).toBe('morning');
    expect(listeningMoment(hours(15))).toBe('afternoon');
    expect(listeningMoment(hours(21))).toBe('evening');
    expect(listeningMoment(hours(2))).toBe('night');
    expect(listeningMoment(Array(24).fill(0))).toBeNull();
  });
});

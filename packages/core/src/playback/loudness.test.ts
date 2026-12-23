/**
 * @file loudness.test.ts
 * @description Unit tests of the volume normalization rule.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import { describe, expect, it } from 'vitest';
import { volumeFactor } from './loudness.ts';

describe('volumeFactor', () => {
  const loud = { trackGain: -10, albumGain: -7 };

  it('leaves the volume alone when off', () => {
    expect(volumeFactor('off', loud)).toBe(1);
  });

  it('turns a loud song down to the target', () => {
    expect(volumeFactor('track', loud)).toBeCloseTo(10 ** (-6 / 20), 5);
    expect(volumeFactor('album', loud)).toBeCloseTo(10 ** (-3 / 20), 5);
  });

  it('never turns a quiet song up', () => {
    expect(volumeFactor('track', { trackGain: 12 })).toBe(1);
  });

  it('uses the song gain when the album has none, and a usual level when nothing is known', () => {
    expect(volumeFactor('album', { trackGain: -10 })).toBe(volumeFactor('track', loud));
    expect(volumeFactor('track', undefined)).toBeCloseTo(10 ** (-4 / 20), 5);
    expect(volumeFactor('track', { trackGain: Number.NaN })).toBe(volumeFactor('track', undefined));
  });
});

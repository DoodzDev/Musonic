/**
 * @file best.test.ts
 * @description Tests for the top result of a search (best artist, typos).
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

import {describe, expect, it} from 'vitest';
import {bestArtist, foldName, isTypoOf, matchesWords} from './best.ts';

const list = (...names: string[]) => names.map(name => ({name}));

describe('bestArtist', () => {
  it('takes the artist named as typed, accents and case aside', () => {
    expect(bestArtist(list('Adèle Castillon', 'Angèle'), 'angele')?.name).toBe('Angèle');
  });
  it('else one whose name starts with the text', () => {
    expect(bestArtist(list('Raye', 'Hans Zimmer'), 'hans zim')?.name).toBe('Hans Zimmer');
  });
  it('else the first artist when the text is its name with a typo', () => {
    expect(bestArtist(list('Stromae', 'Ströme'), 'stromea')?.name).toBe('Stromae');
    expect(bestArtist(list('Beyoncé'), 'beyonse')?.name).toBe('Beyoncé');
  });
  it('none when nothing is close', () => {
    expect(bestArtist(list('Daft Punk'), 'one more')).toBeNull();
    expect(bestArtist(list('Daft Punk'), '  ')).toBeNull();
    expect(bestArtist([], 'daft')).toBeNull();
  });
});

describe('isTypoOf', () => {
  it('counts a swap of two letters as one edit', () => {
    expect(isTypoOf('stromea', 'Stromae')).toBe(true);
    expect(isTypoOf('daft pnk', 'Daft Punk')).toBe(true);
  });
  it('is never the same name', () => {
    expect(isTypoOf('angele', 'Angèle')).toBe(false);
    expect(foldName(' Angèle ')).toBe('angele');
  });
  it('refuses far names', () => {
    expect(isTypoOf('pnl', 'SCH')).toBe(false);
  });
});

describe('matchesWords', () => {
  it('finds title and artist together, accents and case aside', () => {
    expect(matchesWords('hoppi sigur', 'Hoppípolla', 'Sigur Rós')).toBe(true);
    expect(matchesWords('BEYONCE', 'Halo', 'Beyoncé')).toBe(true);
  });
  it('wants every word', () => {
    expect(matchesWords('hoppi bjork', 'Hoppípolla', 'Sigur Rós')).toBe(false);
  });
  it('shows everything when nothing is typed', () => {
    expect(matchesWords('  ', 'Halo', undefined)).toBe(true);
  });
});

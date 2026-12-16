/**
 * @file lrcred.test.ts
 * @description Tests for the enhanced LRC parser and the choice among lrc.red hits.
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

import { describe, expect, it } from 'vitest';
import { parseEnhancedLrc, pickLrcRed } from './lrcred.ts';

describe('parseEnhancedLrc', () => {
  it('gives each word its start and end, the line its end', () => {
    const [line] = parseEnhancedLrc('[ti:Creep]\n[00:19.76]<00:19.76>When <00:20.11>you were <00:20.33>here <00:21.90>');
    expect(line).toEqual({
      start: 19760,
      end: 21900,
      value: 'When you were here',
      words: [
        { start: 19760, end: 20110, value: 'When ' },
        { start: 20110, end: 20330, value: 'you were ' },
        { start: 20330, end: 21900, value: 'here ' },
      ],
    });
  });

  it('keeps a line without word times, skips tags and empty lines', () => {
    expect(parseEnhancedLrc('[ar:X]\r\n[01:02.123]Just a line\n[00:03.00]\n[00:04.00]<00:04.00><00:05.00>')).toEqual([
      { start: 62123, value: 'Just a line' },
    ]);
  });

  it('ends the last word a second later when no closing time is given', () => {
    const [line] = parseEnhancedLrc('[00:01.00]<00:01.00>Oh <00:01.50>no');
    expect(line.words?.[1]).toEqual({ start: 1500, end: 2500, value: 'no' });
    expect(line.end).toBe(2500);
  });
});

describe('pickLrcRed', () => {
  const hit = (title: string, artist: string, duration?: number, isrc = `${title}-${duration}`) => ({ isrc, title, artist, duration });

  it('matches the title without accents or "(feat. …)", the artist among the credited ones', () => {
    const hits = [hit('Balance ton quoi', 'Angèle', 189.48), hit('Tout oublier (feat. Roméo Elvis)', 'Angèle, Roméo Elvis', 211)];
    expect(pickLrcRed(hits, { title: 'Tout oublier', artist: 'Angèle • Roméo Elvis', duration: 212 })?.title).toBe('Tout oublier (feat. Roméo Elvis)');
    expect(pickLrcRed(hits, { title: 'balance ton quoi', artist: 'Angele' })?.title).toBe('Balance ton quoi');
  });

  it('takes the closest length within 3 s, refuses other songs and artists', () => {
    const hits = [hit('Creep', 'Radiohead', 238.6), hit('Creep', 'Radiohead', 256), hit('Creep', 'Macy Gray', 238)];
    expect(pickLrcRed(hits, { title: 'Creep', artist: 'Radiohead', duration: 239 })?.duration).toBe(238.6);
    expect(pickLrcRed(hits, { title: 'Creep', artist: 'Radiohead', duration: 300 })).toBeNull();
    expect(pickLrcRed(hits, { title: 'Karma Police', artist: 'Radiohead' })).toBeNull();
    expect(pickLrcRed(hits, { title: 'Creep', artist: 'TLC', duration: 238 })).toBeNull();
  });
});

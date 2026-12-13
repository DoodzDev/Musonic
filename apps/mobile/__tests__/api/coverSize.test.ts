/**
 * @file coverSize.test.ts
 * @description Covers are asked in a few standard sizes (AUD-018 C8).
 * @author DoodzProg
 */
import {coverSize} from '../../src/api/coverSize';

describe('coverSize', () => {
  it('rounds every size the app asks up to a standard one', () => {
    expect(coverSize(96)).toBe(128); // row
    expect(coverSize(112)).toBe(128); // tile
    expect(coverSize(200)).toBe(300);
    expect(coverSize(300)).toBe(300); // card, artwork
    expect(coverSize(528)).toBe(600); // hero, shared with the player
    expect(coverSize(600)).toBe(600);
    expect(coverSize(1000)).toBe(1000);
  });

  it('never asks more than the largest standard size', () => {
    expect(coverSize(4000)).toBe(1000);
  });
});

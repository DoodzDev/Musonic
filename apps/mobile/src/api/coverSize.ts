/**
 * @file coverSize.ts
 * @description Sizes a cover is ever asked in, as the web's: a row (96 px), a
 *   tile (112), a card (300), the hero (528) and the player (600) share a few
 *   files instead of one per size, in the server's cache and the image cache
 *   (AUD-018 C8).
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

const COVER_SIZES = [128, 300, 600, 1000];

/** The smallest standard size at least as big as asked. */
export function coverSize(asked: number): number {
  return COVER_SIZES.find(s => s >= asked) ?? COVER_SIZES[COVER_SIZES.length - 1];
}

/**
 * @file best.ts
 * @description The artist a search most likely means, for the "Top result" of the app and the
 *   web: the one named as typed, else one whose name starts with it, else the first artist
 *   when the text is its name with a typo or two ("stromea" for "Stromae"). Also the filter of
 *   the lists already on screen (my music, liked songs, a playlist, the library).
 * @author DoodzProg
 * @version 0.2.0
 * @license CC-BY-NC-4.0
 */

/** A name without accents, case, or the spaces around it: "Angèle " -> "angele". */
export function foldName(value: string | undefined): string {
  return (value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/**
 * Whether a row shows in a filtered list: every word typed is somewhere in its texts (title,
 * artist…), accents and case ignored, as the server's search. "hoppi sigur" finds "Hoppípolla"
 * by Sigur Rós. No word typed: every row.
 */
export function matchesWords(query: string, ...texts: (string | undefined)[]): boolean {
  return wordFilter(query)(...texts);
}

/** `matchesWords` for a long list: the query is read once. */
export function wordFilter(query: string): (...texts: (string | undefined)[]) => boolean {
  const words = foldName(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return () => true;
  return (...texts) => {
    const row = foldName(texts.filter(Boolean).join(' '));
    return words.every(w => row.includes(w));
  };
}

/** Edits between two texts, a swap of two letters counting as one (optimal string alignment). */
function edits(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  const d: number[][] = Array.from({length: x.length + 1}, (_, i) => Array.from({length: y.length + 1}, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= x.length; i++) {
    for (let j = 1; j <= y.length; j++) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[x.length][y.length];
}

/**
 * Whether `typed` is `name` with a typo or two: close, not the same. One edit allowed, one more
 * every 5 letters (the server's rule, `search3`).
 */
export function isTypoOf(typed: string, name: string): boolean {
  const a = foldName(typed);
  const b = foldName(name);
  return a !== b && edits(a, b) <= 1 + Math.floor([...a].length / 5);
}

/** The artist a search most likely means, among its results in their order; `null` if none. */
export function bestArtist<T extends {name: string}>(artists: readonly T[], query: string): T | null {
  const q = foldName(query);
  if (!q) return null;
  return (
    artists.find(a => foldName(a.name) === q) ??
    artists.find(a => foldName(a.name).startsWith(q)) ??
    (artists[0] && isTypoOf(q, artists[0].name) ? artists[0] : null)
  );
}

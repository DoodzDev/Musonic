/**
 * @file downloadAccounts.ts
 * @description Which account owns the downloaded tracks: each one only sees its own, and finds
 *   them again when it comes back, even after a log out. Pure functions, for the tests; the
 *   store (`downloadStore`) keeps the signed-in account's tracks apart from the others'.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

type Tracks<D> = Record<string, D>;

export type AccountDownloads<D> = {
  /** Account `downloads` belongs to; null for tracks saved before accounts were kept apart. */
  owner: string | null;
  downloads: Tracks<D>;
  /** The other accounts' tracks, by account. */
  others: Record<string, Tracks<D>>;
};

/** Same server and same name: the same account, whatever id it was given when signing in. */
export function accountKey(account: {url: string; username: string}): string {
  return `${account.username.trim().toLowerCase()}@${serverOf(account.url)}`;
}

function serverOf(url: string): string {
  return url.trim().toLowerCase().replace(/\/+$/, '');
}

/**
 * The tracks once `next` is signed in. Tracks saved before accounts were kept apart belong to
 * nobody in particular: every account already on the phone (`known`) keeps them, so that none
 * loses its own.
 */
export function switchAccount<D>(state: AccountDownloads<D>, next: string, known: readonly string[]): AccountDownloads<D> {
  const {owner, downloads} = state;
  if (owner === next) return state;
  const others = {...state.others};
  if (owner === null) {
    for (const key of known) if (key !== next) others[key] = {...downloads, ...others[key]};
    const own = others[next];
    delete others[next];
    return {owner: next, downloads: {...downloads, ...own}, others};
  }
  others[owner] = downloads;
  const own = others[next] ?? {};
  delete others[next];
  return {owner: next, downloads: own, others};
}

/** Every saved track, whoever it belongs to. */
export function allTracks<D>(state: AccountDownloads<D>): D[] {
  return [state.downloads, ...Object.values(state.others)].flatMap(tracks => Object.values(tracks));
}

/** The same track already saved by another account of the same server. */
export function savedByAnother<D>(state: AccountDownloads<D>, account: string, trackId: string): D | undefined {
  const server = account.slice(account.lastIndexOf('@'));
  for (const [key, tracks] of Object.entries(state.others)) {
    if (key.endsWith(server) && key.slice(key.lastIndexOf('@')) === server && tracks[trackId]) return tracks[trackId];
  }
  return undefined;
}

/** Start of the account's file names: two servers can give the same id to different songs. */
export function filePrefix(account: string): string {
  let h = 5381;
  for (let i = 0; i < account.length; i++) h = (Math.imul(h, 33) ^ account.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

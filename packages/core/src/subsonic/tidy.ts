/**
 * @file tidy.ts
 * @description Makes a Subsonic answer safe to show, whatever the server left out: `null` fields
 *   read as absent, empty list entries and items without an id are dropped, and every song,
 *   album, artist and playlist has the texts and counts the screens rely on. Done once, where
 *   the answers come in, so that no screen has to check (#38).
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

type Json = Record<string, unknown>;

/** Shown for a song, album, artist or playlist the server gives no name. */
export const NO_NAME = '—';

type Kind = 'song' | 'entry' | 'album' | 'artist' | 'playlist' | 'credit' | 'titled';

/**
 * A real artist name, worth a search online: not our own dash, nor what servers write for files
 * without tags or for compilations (searching those finds an unrelated artist).
 */
export function isArtistName(name: string | null | undefined): name is string {
  const n = name?.trim().toLowerCase();
  return !!n && n !== NO_NAME && !/^\[?(unknown artist|various artists)\]?$/.test(n);
}

/** What the entries of a list are, by its key. */
const KINDS: Record<string, Kind | undefined> = {
  song: 'song',
  similarSongs: 'song',
  forYou: 'song',
  entry: 'entry',
  album: 'album',
  appearsOn: 'album',
  recent: 'album',
  frequent: 'album',
  newest: 'album',
  random: 'album',
  similarArtistAlbums: 'album',
  artist: 'artist',
  similarArtist: 'artist',
  playlist: 'playlist',
  playlists: 'playlist',
  // Names beside a song or in the statistics: they may have no id.
  artists: 'credit',
  // Podcasts: an episode found by person has no id yet.
  podcast: 'titled',
  channel: 'titled',
  episode: 'titled',
};

/** Lists that some servers send as the item itself when there is only one. */
const LISTS: Record<string, readonly string[] | undefined> = {
  albumList2: ['album'],
  artist: ['album'],
  album: ['song'],
  playlist: ['entry'],
  playlists: ['playlist'],
  artists: ['index'],
  index: ['artist'],
  artistInfo2: ['similarArtist'],
  topSongs: ['song'],
  similarSongs2: ['song'],
  randomSongs: ['song'],
  songsByGenre: ['song'],
  genres: ['genre'],
  starred2: ['song', 'album', 'artist'],
  searchResult3: ['song', 'album', 'artist'],
  podcasts: ['channel'],
  channel: ['episode'],
  newestPodcasts: ['episode'],
};

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

// Every answer goes through here, up to a whole library on a modest phone: plain loops, and
// nothing written when the item is already right (nearly always).

/** A text to show: not empty, not only spaces. */
function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && (value.charCodeAt(0) > 32 || value.trim() !== '');
}

/** A text a server may send as a number (an album called 1989). */
function text(value: unknown): string {
  return isText(value) ? value : typeof value === 'number' ? String(value) : '';
}

function complete(item: Json, kind: Kind): void {
  switch (kind) {
    case 'song':
    case 'entry':
      if (!isText(item.title)) item.title = text(item.title) || text(item.name) || NO_NAME;
      if (!isText(item.artist)) item.artist = text(item.artist);
      if (!isText(item.album)) item.album = text(item.album);
      return;
    case 'titled':
      item.title = text(item.title) || NO_NAME;
      return;
    default:
      if (!isText(item.name)) item.name = text(item.name) || text(item.title) || NO_NAME;
  }
  if (kind === 'album' && !isText(item.artist)) item.artist = text(item.artist);
  if (kind === 'playlist') {
    item.songCount = Number(item.songCount) || 0;
    item.duration = Number(item.duration) || 0;
  }
}

function hasId(item: Json): boolean {
  return item.id !== undefined && item.id !== null && item.id !== '';
}

function walk(value: Json, name?: string): void {
  const lists = name === undefined ? undefined : LISTS[name];
  if (lists) for (const list of lists) if (isObject(value[list])) value[list] = [value[list]];
  for (const key in value) {
    const child = value[key];
    if (typeof child !== 'object') continue;
    if (child === null) {
      delete value[key];
    } else if (Array.isArray(child)) {
      if (child.length) value[key] = tidyList(child, KINDS[key], key);
    } else {
      walk(child as Json, key);
      const kind = KINDS[key];
      if (kind && hasId(child as Json)) complete(child as Json, kind);
    }
  }
}

function tidyList(list: unknown[], kind: Kind | undefined, name: string): unknown[] {
  let kept = list;
  if (kind === 'entry') {
    // Songs are removed from a playlist by position: an entry that cannot be read keeps its place.
    kept = list.map((v, i) => (isObject(v) && hasId(v) ? v : { ...(isObject(v) ? v : {}), id: `missing-${i}` }));
  } else {
    const needsId = kind && kind !== 'credit' && kind !== 'titled';
    const good = (v: unknown) => v !== null && (!kind || isObject(v)) && (!needsId || hasId(v as Json));
    if (!list.every(good)) kept = list.filter(good);
  }
  for (let i = 0; i < kept.length; i++) {
    const item = kept[i];
    if (!isObject(item)) continue;
    walk(item, name);
    if (kind) complete(item, kind);
  }
  return kept;
}

/** Tidies an answer just parsed (changed in place) and returns it. */
export function tidyAnswer<T>(answer: T): T {
  if (answer && typeof answer === 'object') walk(answer as Json);
  return answer;
}

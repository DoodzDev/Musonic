/**
 * @file lrcred.ts
 * @description Lyrics synced word by word (karaoke) from lrc.red (https://lrc.red/api).
 *   Its conditions: say who calls (a User-Agent, or `X-Client-ID` from a browser, naming the
 *   app with a link and an email) and link back to lrc.red wherever its lyrics are shown
 *   (`source: 'lrc.red'`). The song is found by title and artist, then its enhanced LRC
 *   (`[mm:ss.xx]<mm:ss.xx>word <mm:ss.xx>word <mm:ss.xx>`) gives each word's time.
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

import type { LyricWord, StructuredLyrics } from '../subsonic/types.ts';

const LRC_RED_URL = 'https://lrc.red';
/** How the clients name themselves to lrc.red (its first condition). */
export const LRC_RED_CLIENT = 'Musonic (https://github.com/DoodzDev/Musonic)';
export const LRC_RED_PAGE = 'https://lrc.red';
const DURATION_TOLERANCE_S = 3;

export interface LrcRedHit {
  isrc: string;
  title: string;
  artist: string;
  album?: string;
  duration?: number;
}

const TIME = /(\d{1,2}):(\d{2})\.(\d{2,3})/;
const ms = (m: RegExpMatchArray) => (Number(m[1]) * 60 + Number(m[2])) * 1000 + Number(m[3].padEnd(3, '0'));

/**
 * Parses enhanced LRC: each word after its start time; the time after the last word ends the
 * line. A line without word times keeps its line time only.
 */
export function parseEnhancedLrc(lrc: string): StructuredLyrics['line'] {
  const lines: StructuredLyrics['line'] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const head = raw.match(/^\[(\d{1,2}):(\d{2})\.(\d{2,3})\](.*)$/);
    if (!head) continue;
    const start = ms(head);
    const body = head[4];
    const parts = body.split(/<(\d{1,2}:\d{2}\.\d{2,3})>/);
    // parts: [before, time1, text1, time2, text2, …]
    if (parts.length < 3) {
      const value = body.trim();
      if (value) lines.push({ start, value });
      continue;
    }
    const words: LyricWord[] = [];
    let end: number | undefined;
    for (let i = 1; i < parts.length; i += 2) {
      const at = ms(parts[i].match(TIME)!);
      const text = parts[i + 1] ?? '';
      if (words.length) words[words.length - 1].end = at;
      if (text.trim()) words.push({ start: at, end: at, value: text });
      else end = at;
    }
    if (!words.length) continue;
    const last = words[words.length - 1];
    if (last.end === last.start) last.end = end ?? last.start + 1000;
    const value = words.map((w) => w.value).join('').trim();
    lines.push({ start, end: end ?? last.end, value, words });
  }
  return lines;
}

/** Lower case, no accents, no "(feat. …)" or "- Remastered": catalogs spell titles differently. */
function fold(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s[-–]\s.*$/, '')
    .replace(/[([].*?[)\]]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** The hit that is this song: same title, the artist among the credited ones, same length (±3 s). */
export function pickLrcRed(hits: LrcRedHit[], song: { title: string; artist?: string; duration?: number }): LrcRedHit | null {
  const title = fold(song.title);
  const artists = (song.artist ?? '').split(/\s*[•,&]\s*|\s+feat\.?\s+/i).map(fold).filter(Boolean);
  const fits = hits.filter((h) => {
    if (fold(h.title) !== title) return false;
    const hitArtist = fold(h.artist);
    if (artists.length && !artists.some((a) => hitArtist.includes(a) || a.includes(hitArtist))) return false;
    return song.duration == null || h.duration == null || Math.abs(h.duration - song.duration) <= DURATION_TOLERANCE_S;
  });
  if (song.duration != null) {
    const d = song.duration;
    fits.sort((a, b) => Math.abs((a.duration ?? d) - d) - Math.abs((b.duration ?? d) - d));
  }
  return fits[0] ?? null;
}

/**
 * The song's lyrics from lrc.red, word-synced when it has them (`null`: not found or
 * unreachable). `headers`: how the caller names itself, e.g. `{ 'X-Client-ID': … }` in a
 * browser, `{ 'User-Agent': … }` elsewhere.
 */
export async function fetchLrcRedLyrics(
  song: { title: string; artist?: string; duration?: number },
  headers: Record<string, string>,
  signal?: AbortSignal,
): Promise<StructuredLyrics | null> {
  if (!song.artist) return null;
  try {
    const main = song.artist.split(/\s*[•,]\s*/)[0];
    const q = new URLSearchParams({ q: `${song.title.replace(/\s*[([].*?[)\]]/g, '')} ${main}` });
    const res = await fetch(`${LRC_RED_URL}/search.json?${q}`, { headers, signal });
    if (!res.ok) return null;
    const hit = pickLrcRed(((await res.json()) as { hits?: LrcRedHit[] }).hits ?? [], song);
    if (!hit) return null;
    const lrc = await fetch(`${LRC_RED_URL}/s/${encodeURIComponent(hit.isrc)}.lrc`, { headers, signal });
    if (!lrc.ok) return null;
    const line = parseEnhancedLrc(await lrc.text());
    return line.length ? { synced: true, line, source: 'lrc.red' } : null;
  } catch (error) {
    // Not `instanceof DOMException`: the mobile app's engine has no DOMException.
    if ((error as { name?: string } | null)?.name === 'AbortError') throw error;
    return null;
  }
}

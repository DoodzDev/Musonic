/**
 * @file onlineIds.ts
 * @description Ids of Deezer albums and songs from outside the library ("For
 *   you", search, autoplay, magic mixes). Musonic Server reads `dz-album-…` /
 *   `dz-track-…`; a classic OctoFiesta proxy reads `ext-deezer-album-…` /
 *   `ext-deezer-song-…`. The server kind comes from the connectivity ping;
 *   until the first answer, Musonic Server is assumed.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

let musonicServer = true;

/** Called on every server ping with whether it is Musonic Server. */
export function setMusonicServer(isMusonic: boolean): void {
  musonicServer = isMusonic;
}

/** Whether the active server is Musonic Server (true until the first answer). */
export function isMusonicServer(): boolean {
  return musonicServer;
}

/** Id of a Deezer album, as the active server reads it. */
export function deezerAlbumId(deezerId: number | string): string {
  return musonicServer ? `dz-album-${deezerId}` : `ext-deezer-album-${deezerId}`;
}

/** Id of a Deezer song, as the active server reads it. */
export function deezerSongId(deezerId: number | string): string {
  return musonicServer ? `dz-track-${deezerId}` : `ext-deezer-song-${deezerId}`;
}

/** Id of a Deezer artist, as the active server reads it. */
export function deezerArtistId(deezerId: number | string): string {
  return musonicServer ? `dz-artist-${deezerId}` : `ext-deezer-artist-${deezerId}`;
}

/** A song or album from the online catalogue, not (yet) in the library: never downloadable. */
export function isOnlineId(id: string | number): boolean {
  const s = String(id);
  return s.startsWith('ext-') || s.startsWith('dz-');
}

/**
 * Saved text with the OctoFiesta ids of Deezer items turned into Musonic Server ones, URLs
 * included (`…?id=ext-deezer-song-1` → `…?id=dz-track-1`).
 */
export function toMusonicOnlineIds(text: string): string {
  return text
    .replace(/ext-deezer-song-(\d+)/g, 'dz-track-$1')
    .replace(/ext-deezer-album-(\d+)/g, 'dz-album-$1')
    .replace(/ext-deezer-artist-(\d+)/g, 'dz-artist-$1');
}

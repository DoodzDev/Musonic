/**
 * @file radio.ts
 * @description Radios (from a song, an artist or an album): the first pick that starts one, and
 *   the refills the playback engine asks for when its songs to come run low. Pure fetching: the
 *   engine decides where the songs go.
 * @author DoodzProg
 * @version 1.0.1
 * @license CC-BY-NC-4.0
 */
import {getRadio} from '../../api/endpoints/library';
import {getCoverArtUrl, getStreamUrl} from '../../api/client';
import type {Track} from '../../store/playerStore';

/** Songs asked per request: enough for a long drive between two refills. */
export const RADIO_PICK = 40;

function radioTrack(s: any): Track {
  const id = String(s.id);
  return {
    id,
    title: s.title,
    artist: s.artist ?? '',
    album: s.album ?? '',
    duration: s.duration ?? 0,
    replayGain: s.replayGain,
    coverArt: s.coverArt,
    streamUrl: getStreamUrl(id),
    url: getStreamUrl(id),
    artwork: getCoverArtUrl(s.coverArt ?? id, 300),
    artistId: s.artistId ? String(s.artistId) : undefined,
  };
}

/** A new pick for the radio of `seedId`, without the ids in `exclude`. Errors give nothing. */
export async function fetchRadioTracks(seedId: string, exclude: string[], count = RADIO_PICK): Promise<Track[]> {
  const songs = await getRadio(seedId, count, exclude).catch(() => []);
  return (songs as any[]).map(radioTrack);
}


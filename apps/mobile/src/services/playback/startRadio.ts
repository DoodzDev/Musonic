/**
 * @file startRadio.ts
 * @description Starts a radio from a song, an artist or an album: the first pick, then the
 *   playback engine refills it as it plays (radio.ts).
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import {getT} from '../../i18n';
import type {Track} from '../../store/playerStore';
import {playbackEngine} from './engine';
import {fetchRadioTracks} from './radio';

/**
 * Starts the radio of `seedId`. With `track` (a song), it plays first and the radio follows.
 * `false`: nothing to play (no similar song found, or the server did not answer).
 */
export async function startRadio(seedId: string, name: string, track?: Track): Promise<boolean> {
  const pick = await fetchRadioTracks(seedId, [seedId]);
  if (pick.length === 0) return false;
  const tracks = track ? [track, ...pick.filter(t => t.id !== track.id)] : pick;
  await playbackEngine.playContext({
    source: {type: 'radio', id: seedId, name: getT().songOptions.radioName(name)},
    tracks,
    startTrackId: tracks[0].id,
  });
  return true;
}

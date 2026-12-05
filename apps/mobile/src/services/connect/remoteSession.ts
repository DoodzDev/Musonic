/**
 * @file remoteSession.ts
 * @description The device the phone controls through Musonic Connect, in the
 *   phone's media session (ISS-060). While another device plays and the phone
 *   does not (the screens' remote mode), the notification, the lock screen,
 *   StandBy screens, launcher widgets and watches show that device's track and
 *   their buttons control it, as in Spotify. Native player only: the session
 *   shows the phone's own player again as soon as the phone plays.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import {positionOf, type ConnectSnapshot, type RemotePlayer} from '@musonic/core/connect';
import TrackPlayer, {Event, showRemote, usesNativePlayer, type SessionRemote} from '../player';
import {playerArtwork} from '../playerArtwork';
import {connectSnapshot, elsewhereNow, isPlayingHere, sendConnectCommand, subscribeConnect} from './connectService';

/** The device to show in the session, or null for the phone's own player (same rule as the screens). */
export function remoteToShow(snapshot: ConnectSnapshot, playingHere: boolean): RemotePlayer | null {
  if (playingHere || !snapshot.sync) return null;
  const remote = elsewhereNow(snapshot);
  return remote?.track ? remote : null;
}

/** What the native session gets for `remote`. */
export function sessionRemoteOf(remote: RemotePlayer, now = Date.now()): SessionRemote {
  let artwork: string | undefined;
  try {
    artwork = playerArtwork({id: remote.track ?? '', coverArt: remote.coverArt ?? undefined}) || undefined;
  } catch {
    artwork = undefined;
  }
  return {
    id: remote.track ?? '',
    title: remote.title ?? '',
    artist: remote.artist ?? '',
    album: remote.album ?? '',
    artwork,
    duration: remote.duration ?? 0,
    position: positionOf(remote, now) / 1000,
    playing: remote.playing,
  };
}

let shown: string | null = null;
let sentKey = '';

function refresh(): void {
  const remote = remoteToShow(connectSnapshot(), isPlayingHere());
  if (!remote) {
    if (shown === null) return;
    shown = null;
    sentKey = '';
    showRemote(null).catch(() => {});
    return;
  }
  shown = remote.device;
  const key = [remote.device, remote.track, remote.playing, remote.position, remote.positionAt, remote.title].join('|');
  if (key === sentKey) return;
  sentKey = key;
  showRemote(sessionRemoteOf(remote)).catch(() => {});
}

/**
 * A button of another app (notification, lock screen, StandBy, widget, watch)
 * pressed while the session shows a device elsewhere: sent to that device.
 * False when the session shows the phone's own player.
 */
export function controlShownRemote(action: 'play' | 'pause' | 'next' | 'previous' | 'seek', seconds?: number): boolean {
  if (!shown) return false;
  sendConnectCommand(shown, action, action === 'seek' ? {position: Math.max(0, Math.round((seconds ?? 0) * 1000))} : undefined);
  return true;
}

let started = false;

/** Started once by the playback service, after Connect. */
export function startRemoteSession(): void {
  if (started || !usesNativePlayer) return;
  started = true;
  subscribeConnect(refresh);
  // Connect updates « playing here » first: its listener was added before this one.
  TrackPlayer.addEventListener(Event.PlaybackState, refresh);
  refresh();
}

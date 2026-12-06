/**
 * @file remoteSession.test.ts
 * @description The phone's media session shows the device it controls through
 *   Musonic Connect (ISS-060): only while the phone does not play and synced
 *   playback is on, with that device's track and position, and the buttons of
 *   other apps then go to that device instead of the phone.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import type {ConnectSnapshot, RemotePlayer} from '@musonic/core/connect';

const mockShowRemote = jest.fn(async (_remote: unknown) => {});
const mockSend = jest.fn();
let mockSnapshot: ConnectSnapshot;
let mockPlayingHere = false;
let mockOnChange: (() => void) | null = null;

jest.mock('../../src/services/player', () => ({
  __esModule: true,
  default: {addEventListener: () => ({remove: () => {}})},
  Event: {PlaybackState: 'playback-state'},
  usesNativePlayer: true,
  showRemote: (remote: unknown) => mockShowRemote(remote),
}));
jest.mock('../../src/services/playerArtwork', () => ({
  playerArtwork: ({id, coverArt}: {id: string; coverArt?: string}) => `content://musonic.artwork/track_${coverArt || id}`,
}));
jest.mock('../../src/services/connect/connectService', () => ({
  connectSnapshot: () => mockSnapshot,
  isPlayingHere: () => mockPlayingHere,
  sendConnectCommand: (...args: unknown[]) => mockSend(...args),
  subscribeConnect: (listener: () => void) => {
    mockOnChange = listener;
    return () => {};
  },
  // Same rule as the real one for these cases: the last device used elsewhere.
  elsewhereNow: (s: ConnectSnapshot) => Object.values(s.players).find(p => p.device !== 'phone') ?? null,
}));

import {controlShownRemote, remoteToShow, sessionRemoteOf, startRemoteSession} from '../../src/services/connect/remoteSession';

const pc: RemotePlayer = {
  device: 'pc',
  track: 't1',
  title: 'Axe',
  artist: 'The Steel Woods',
  album: 'Straw in the Wind',
  coverArt: 'al-1',
  duration: 197,
  position: 10_000,
  positionAt: 1,
  playing: true,
  anchor: 1_000,
} as unknown as RemotePlayer;

const snapshotWith = (players: RemotePlayer[], sync = true): ConnectSnapshot => ({
  connected: true,
  devices: [],
  players: Object.fromEntries(players.map(p => [p.device, p])),
  sync,
});

describe('remoteToShow', () => {
  it('shows the device playing elsewhere while the phone does not play', () => {
    expect(remoteToShow(snapshotWith([pc]), false)?.device).toBe('pc');
  });

  it('shows the phone again as soon as it plays', () => {
    expect(remoteToShow(snapshotWith([pc]), true)).toBeNull();
  });

  it('shows nothing with synced playback off or without a track', () => {
    expect(remoteToShow(snapshotWith([pc], false), false)).toBeNull();
    expect(remoteToShow(snapshotWith([{...pc, track: null} as unknown as RemotePlayer]), false)).toBeNull();
  });
});

describe('sessionRemoteOf', () => {
  it('gives the track, an app cover and the position moved on since the anchor', () => {
    expect(sessionRemoteOf(pc, 4_000)).toEqual({
      id: 't1',
      title: 'Axe',
      artist: 'The Steel Woods',
      album: 'Straw in the Wind',
      artwork: 'content://musonic.artwork/track_al-1',
      duration: 197,
      position: 13,
      playing: true,
    });
  });
});

describe('session and buttons', () => {
  beforeAll(() => {
    mockSnapshot = snapshotWith([]);
    startRemoteSession();
  });

  it('keeps the phone and its buttons while nothing plays elsewhere', () => {
    expect(controlShownRemote('next')).toBe(false);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('shows the other device, sends it the buttons, then gives the phone back', () => {
    mockSnapshot = snapshotWith([pc]);
    mockOnChange?.();
    expect(mockShowRemote).toHaveBeenLastCalledWith(expect.objectContaining({id: 't1', playing: true}));

    expect(controlShownRemote('pause')).toBe(true);
    expect(controlShownRemote('seek', 42.4)).toBe(true);
    expect(mockSend).toHaveBeenNthCalledWith(1, 'pc', 'pause', undefined);
    expect(mockSend).toHaveBeenNthCalledWith(2, 'pc', 'seek', {position: 42_400});

    // The same state again: nothing new sent to the native side.
    const calls = mockShowRemote.mock.calls.length;
    mockOnChange?.();
    expect(mockShowRemote.mock.calls.length).toBe(calls);

    mockPlayingHere = true;
    mockOnChange?.();
    expect(mockShowRemote).toHaveBeenLastCalledWith(null);
    expect(controlShownRemote('next')).toBe(false);
  });
});

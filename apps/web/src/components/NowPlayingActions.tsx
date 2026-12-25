/**
 * @file NowPlayingActions.tsx
 * @description Like and "+" / "✓" (playlists) of the playing track, beside
 *   its title in the player bar and the full player.
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Song } from '@musonic/core';
import { tr } from '../i18n/index.ts';
import { isLiked, usePlaylistActions } from '../player/usePlaylistActions.ts';
import { usePlaylistMembership } from '../player/usePlaylistMembership.ts';
import { colors } from '../theme/tokens.ts';
import { PlaylistPicker } from './PlaylistPicker.tsx';
import { CheckCircleGreenIcon } from './icons/CheckCircleGreenIcon.tsx';
import { HeartIcon } from './icons/HeartIcon.tsx';
import { PlusCircleIcon } from './icons/PlusCircleIcon.tsx';
import { DotsHorizontalIcon } from './icons/DotsHorizontalIcon.tsx';
import { TrackMenu } from './TrackMenu.tsx';

interface Props {
  song: Song | undefined;
  /** Icon size: 18 in the bar, 24 in the full player. */
  size?: number;
  className?: string;
}

export function NowPlayingActions({ song, size = 18, className = 'icon-btn' }: Props) {
  const actions = usePlaylistActions();
  const membership = usePlaylistMembership();
  const [picker, setPicker] = useState(false);
  const [, setLikeRevision] = useState(0);
  const liked = song ? isLiked(song) : false;
  const inPlaylist = !!(song && membership?.get(song.id)?.size);
  const likeLabel = liked ? tr.trackMenu.unlike : tr.trackMenu.like;
  const listLabel = inPlaylist ? tr.trackMenu.inPlaylist : tr.trackMenu.addToPlaylist;

  async function toggleLike() {
    if (!song) return;
    if ((await actions.setLiked(song, !liked)) !== null) setLikeRevision((r) => r + 1);
  }

  return (
    <>
      <button type="button" className={className} onClick={toggleLike} disabled={!song} aria-label={likeLabel} aria-pressed={liked} title={likeLabel}>
        <HeartIcon size={size} filled={liked} color={liked ? colors.accent : 'currentColor'} />
      </button>
      <button type="button" className={className} onClick={() => setPicker(true)} disabled={!song} aria-label={listLabel} title={listLabel}>
        {inPlaylist ? <CheckCircleGreenIcon size={size} /> : <PlusCircleIcon size={size} />}
      </button>
      {picker && song && <PlaylistPicker song={song} onClose={() => setPicker(false)} />}
    </>
  );
}

/** "⋯" of the song playing: its whole menu (radio, queue, album, artist, sleep timer…), as the
 *  app's full player has it. Opens under the button (a sheet along the bottom on a phone). */
export function NowPlayingMore({ song, size = 18, className = 'icon-btn' }: Props) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <button
        type="button"
        className={className}
        disabled={!song}
        aria-haspopup="menu"
        aria-label={tr.trackMenu.more}
        title={tr.trackMenu.more}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 4 });
        }}>
        <DotsHorizontalIcon size={size} />
      </button>
      {/* Out of the bar: its glass (`backdrop-filter`) would place the menu from the bar, out of the window. */}
      {at && song && createPortal(<TrackMenu target={{ song, nowPlaying: true, x: at.x, y: at.y }} onClose={() => setAt(null)} />, document.body)}
    </>
  );
}

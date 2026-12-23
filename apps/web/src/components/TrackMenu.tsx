/**
 * @file TrackMenu.tsx
 * @description Actions on a track, from its "⋯" button, a right click or the song playing: the
 *   mobile track sheet, row for row (same order, wording and icons, from @musonic/icons), under a
 *   header with the cover, title and artist: like, add to a playlist (PlaylistPicker), remove from
 *   the playlist being viewed, play next, add to queue, start its radio, go to the album or the
 *   artist, and from the song playing the sleep timer. Positioned in the viewport (a sheet along
 *   the bottom on a phone), closes on Escape or outside.
 * @author DoodzProg
 * @version 0.4.1
 * @license CC-BY-NC-4.0
 */

import { useApp } from '../context/AppContext.tsx';
import { downloadSongs, downloading, downloads, offlineSupported, removeDownloads } from '../lib/offline.ts';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { Song } from '@musonic/core';
import { tr } from '../i18n/index.ts';
import { usePlayer } from '../player/PlayerContext.tsx';
import { isLiked, usePlaylistActions } from '../player/usePlaylistActions.ts';
import { PlaylistPicker } from './PlaylistPicker.tsx';
import { toast } from '../lib/toast.ts';
import { Icon, type IconName } from '@musonic/icons';
import { Cover } from './Cover.tsx';
import { CheckCircleGreenIcon } from './icons/CheckCircleGreenIcon.tsx';
import { MinusCircleIcon } from './icons/MinusCircleIcon.tsx';
import { SleepTimerDialog } from './SleepTimerDialog.tsx';
import { secondsLeft, useSleepTimer } from '../player/sleepTimer.ts';
import { usePlaylistMembership } from '../player/usePlaylistMembership.ts';

const t = tr.trackMenu;
const MARGIN = 8;

export interface TrackMenuTarget {
  song: Song;
  /** Position of the track in the playlist being viewed (enables "remove from this playlist"). */
  playlistIndex?: number;
  playlistId?: string;
  /** Opened from the song playing: the sleep timer joins the actions (as in the app). */
  nowPlaying?: boolean;
  x: number;
  y: number;
}

/** One action: its icon then its label, as a row of the app's sheet. */
export function ActionRow({ icon, label, onClick, accent, destructive }: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  accent?: boolean;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      className={`menu-row${destructive ? ' is-destructive' : ''}${accent ? ' is-accent' : ''}`}
      role="menuitem"
      onClick={onClick}
    >
      <span className="menu-icon">{icon}</span>
      <span className="menu-ellipsis">{label}</span>
    </button>
  );
}

const icon = (name: IconName) => <Icon name={name} size={22} />;

export function TrackMenu({ target, onClose }: { target: TrackMenuTarget; onClose: () => void }) {
  const { playNext, addToQueue, startRadio } = usePlayer();
  const { client } = useApp();
  const kept = downloads.use().some((s) => s.id === target.song.id);
  const fetching = downloading.use().includes(target.song.id);
  const actions = usePlaylistActions();
  const navigate = useNavigate();
  const [picking, setPicking] = useState(false);
  const [sleeping, setSleeping] = useState(false);
  const { endsAt, endOfTrack } = useSleepTimer();
  const sleepActive = endsAt !== null || endOfTrack;
  const sleepLabel = endsAt !== null
    ? tr.sleepTimer.active(tr.sleepTimer.duration(secondsLeft(endsAt)))
    : endOfTrack ? tr.sleepTimer.active(tr.sleepTimer.endShort) : tr.sleepTimer.button;
  const [pos, setPos] = useState({ left: target.x, top: target.y });
  const ref = useRef<HTMLDivElement>(null);
  const { song } = target;
  const liked = isLiked(song);
  const inPlaylist = !!usePlaylistMembership()?.get(song.id)?.size;

  // Keep the menu inside the window (flip up / left near the edges).
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const left = Math.min(target.x, window.innerWidth - box.width - MARGIN);
    const top = target.y + box.height > window.innerHeight - MARGIN ? Math.max(MARGIN, target.y - box.height) : target.y;
    setPos({ left: Math.max(MARGIN, left), top });
  }, [target.x, target.y]);

  useEffect(() => {
    if (picking || sleeping) return;
    function onPointer(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) onClose();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose, picking, sleeping]);

  const run = (action: () => void | Promise<unknown>, message?: string) => async () => {
    const result = await action();
    onClose();
    if (result === null) toast(tr.library.failed);
    else if (message) toast(message);
  };

  if (picking) return <PlaylistPicker song={song} onClose={onClose} />;
  if (sleeping) return <SleepTimerDialog onClose={onClose} />;

  return (
    <div className="track-menu" role="menu" aria-label={t.label(song.title)} ref={ref} style={pos}>
      <div className="menu-head">
        <Cover coverArt={song.coverArt} size={48} />
        <div className="menu-head-text">
          <div className="menu-head-title menu-ellipsis">{song.title}</div>
          <div className="menu-head-sub menu-ellipsis">
            {song.artist}
            {song.album ? ` • ${song.album}` : ''}
          </div>
          {song.musonicAddedBy && <div className="menu-head-sub menu-ellipsis">{tr.playlistMembers.addedBy(song.musonicAddedBy)}</div>}
        </div>
      </div>
      <div className="menu-separator" />
      <ActionRow
        icon={icon(liked ? 'heart-filled' : 'heart')}
        accent={liked}
        label={liked ? t.unlike : t.like}
        onClick={run(() => actions.setLiked(song, !liked), liked ? t.unliked : t.liked)}
      />
      <ActionRow
        icon={inPlaylist ? <CheckCircleGreenIcon size={22} /> : icon('plus-circle')}
        label={inPlaylist ? t.manageInPlaylists : t.addToPlaylist}
        onClick={() => setPicking(true)}
      />
      {target.playlistId !== undefined && target.playlistIndex !== undefined && (
        <ActionRow
          icon={<MinusCircleIcon size={22} />}
          label={t.removeFromPlaylist}
          onClick={run(() => actions.removeAt(target.playlistId!, target.playlistIndex!, song.id), t.removed)}
        />
      )}
      <ActionRow icon={icon('play-next')} label={t.playNext} onClick={run(() => playNext(song), t.willPlayNext)} />
      <ActionRow icon={icon('queue-add')} label={t.addToQueue} onClick={run(() => addToQueue(song), t.addedToQueue)} />
      <ActionRow
        icon={icon('radio')}
        label={t.startRadio}
        onClick={() => {
          onClose();
          toast(t.radioStarting);
          void startRadio(song.id, song).then((ok) => ok || toast(t.radioEmpty));
        }}
      />
      {offlineSupported && (
        <ActionRow
          icon={icon(kept ? 'download-status' : 'download')}
          label={kept ? tr.offline.remove : fetching ? tr.offline.downloading : tr.offline.download}
          onClick={() => {
            onClose();
            if (kept) void removeDownloads([song.id]).then(() => toast(tr.offline.removed(1)));
            else if (!fetching) {
              toast(tr.offline.started(1));
              void downloadSongs(client, [song]).then((n) => toast(n ? tr.offline.done(n) : tr.library.failed));
            }
          }}
        />
      )}
      {song.albumId && <ActionRow icon={icon('disc')} label={t.goToAlbum} onClick={run(() => navigate(`/album/${song.albumId}`))} />}
      {song.artistId && <ActionRow icon={icon('person')} label={t.goToArtist} onClick={run(() => navigate(`/artist/${song.artistId}`))} />}
      {target.nowPlaying && (
        <ActionRow
          icon={icon('clock')}
          accent={sleepActive}
          label={sleepLabel}
          onClick={() => setSleeping(true)}
        />
      )}
    </div>
  );
}

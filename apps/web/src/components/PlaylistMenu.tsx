/**
 * @file PlaylistMenu.tsx
 * @description "⋯" of a playlist page, as the app's playlist sheet: edit the
 *   playlist, change its cover (kept in this browser, as the app keeps it on the
 *   phone), add it to the queue or to another playlist, delete it. Same icons,
 *   same order, same wording as the app.
 * @author DoodzProg
 * @version 0.1.1
 * @license CC-BY-NC-4.0
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PlaylistWithSongs } from '@musonic/core';
import { Icon, type IconName } from '@musonic/icons';
import { tr } from '../i18n/index.ts';
import { toast } from '../lib/toast.ts';
import { usePlaylistCover } from '../lib/playlistCover.ts';
import { usePlayer } from '../player/PlayerContext.tsx';
import { Cover } from './Cover.tsx';
import { SongsPlaylistPicker } from './SongsPlaylistPicker.tsx';
import { ActionRow } from './TrackMenu.tsx';
import { pinnedEntries, togglePinned } from '../lib/library.ts';
import { downloadSongs, offlineSupported } from '../lib/offline.ts';
import { useApp } from '../context/AppContext.tsx';

const t = tr.playlistMenu;
const MARGIN = 8;
const icon = (name: IconName) => <Icon name={name} size={22} />;

export interface PlaylistMenuProps {
  playlist: PlaylistWithSongs;
  /** The playlist belongs to the person: cover and delete are theirs. */
  mine: boolean;
  /** Its songs may be edited: theirs, or shared with them. */
  canEdit: boolean;
  /** Opens its members (Musonic Server, playlist shared or that can be). */
  onMembers?: () => void;
  x: number;
  y: number;
  onClose: () => void;
  onEdit: () => void;
  onPickCover: () => void;
  onResetCover: () => void;
  onDelete: () => void;
}

export function PlaylistMenu({ playlist, mine, canEdit, onMembers, x, y, onClose, onEdit, onPickCover, onResetCover, onDelete }: PlaylistMenuProps) {
  const { addToQueue } = usePlayer();
  const { client } = useApp();
  const own = usePlaylistCover(playlist.id);
  const isPinned = pinnedEntries.use().includes(`playlist:${playlist.id}`);
  const [picking, setPicking] = useState(false);
  const [pos, setPos] = useState({ left: x, top: y });
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const left = Math.min(x, window.innerWidth - box.width - MARGIN);
    const top = y + box.height > window.innerHeight - MARGIN ? Math.max(MARGIN, y - box.height) : y;
    setPos({ left: Math.max(MARGIN, left), top });
  }, [x, y]);

  useEffect(() => {
    if (picking) return;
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
  }, [onClose, picking]);

  if (picking) return <SongsPlaylistPicker songs={playlist.entry} title={playlist.name} onClose={onClose} />;

  const then = (action: () => void) => () => {
    onClose();
    action();
  };
  const songs = playlist.entry;

  return (
    <div className="track-menu" role="menu" aria-label={t.label(playlist.name)} ref={ref} style={pos}>
      <div className="menu-head">
        <Cover coverArt={playlist.coverArt} playlistId={playlist.id} size={48} />
        <div className="menu-head-text">
          <div className="menu-head-title menu-ellipsis">{playlist.name}</div>
          <div className="menu-head-sub menu-ellipsis">{tr.page.titles(playlist.songCount)}</div>
        </div>
      </div>
      <div className="menu-separator" />
      {canEdit && <ActionRow icon={icon('pencil')} label={t.edit} onClick={then(onEdit)} />}
      {onMembers && <ActionRow icon={icon('people')} label={mine ? tr.playlistMembers.share : tr.playlistMembers.title} onClick={then(onMembers)} />}
      {mine && <ActionRow icon={icon('image')} label={t.editCover} onClick={then(onPickCover)} />}
      {mine && own && <ActionRow icon={icon('refresh')} label={t.resetCover} onClick={then(onResetCover)} />}
      {songs.length > 0 && (
        <ActionRow
          icon={icon('queue-add')}
          label={t.addToQueue}
          onClick={then(() => {
            songs.forEach(addToQueue);
            toast(t.queued(songs.length));
          })}
        />
      )}
      {offlineSupported && songs.length > 0 && (
        <ActionRow
          icon={icon('download')}
          label={tr.offline.download}
          onClick={then(() => {
            toast(tr.offline.started(songs.length));
            void downloadSongs(client, songs).then((n) => toast(tr.offline.done(n)));
          })}
        />
      )}
      {songs.length > 0 && <ActionRow icon={icon('playlist-add')} label={t.addAllToPlaylist} onClick={() => setPicking(true)} />}
      <ActionRow
        icon={icon(isPinned ? 'pin-filled' : 'pin')}
        accent={isPinned}
        label={isPinned ? t.unpin : t.pin}
        onClick={then(() => toast(togglePinned(`playlist:${playlist.id}`) ? tr.library.pinnedToast : tr.library.unpinnedToast))}
      />
      {mine && <ActionRow icon={icon('trash')} label={t.delete} destructive onClick={then(onDelete)} />}
    </div>
  );
}

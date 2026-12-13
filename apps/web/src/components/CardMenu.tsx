/**
 * @file CardMenu.tsx
 * @description Right-click menu of a card (album, artist, playlist, mix, liked
 *   songs): play, play next, add to the queue, add to a playlist, open, go to
 *   the artist. A song card gets the track menu instead.
 * @author DoodzProg
 * @version 0.2.0
 * @license CC-BY-NC-4.0
 */

import type { CardItem, Song } from '@musonic/core';
import { useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router';
import { tr } from '../i18n/index.ts';
import { toast } from '../lib/toast.ts';
import { claimContextMenu } from '../player/contextMenu.ts';
import { usePlayer } from '../player/PlayerContext.tsx';
import { useItemSongs, usePlayItem } from '../player/usePlayItem.ts';
import { describe } from './cardModel.ts';
import { entryOf, pinnedEntries, togglePinned } from '../lib/library.ts';
import { downloadSongs, offlineSupported } from '../lib/offline.ts';
import { useApp } from '../context/AppContext.tsx';
import { isExternalId } from '@musonic/core';
import { TTL_SHORT, useCachedQuery } from '../hooks/useCachedQuery.ts';
import { keys } from '../player/usePlayItem.ts';
import { usePlaylistActions } from '../player/usePlaylistActions.ts';
import { MenuRow, MenuShell } from './MenuShell.tsx';
import { SongsPlaylistPicker } from './SongsPlaylistPicker.tsx';
import { TrackMenu } from './TrackMenu.tsx';

export interface CardMenuTarget {
  item: CardItem;
  list?: Song[];
  x: number;
  y: number;
}

export function CardMenu({ target, onClose }: { target: CardMenuTarget; onClose: () => void }) {
  const t = tr.contextMenu;
  const { item, list } = target;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { playNext, addToQueue } = usePlayer();
  const { client } = useApp();
  const play = usePlayItem();
  const songsOf = useItemSongs();
  const d = describe(item);
  // On the item's own page (its ⋯ button), "Open" leads nowhere.
  const openTo = d.to && d.to !== pathname ? d.to : undefined;
  const entry = entryOf(item);
  const pinned = pinnedEntries.use();
  // Albums and artists: in the library when added to it (a server favorite), as in the app.
  const actions = usePlaylistActions();
  const starred = useCachedQuery(keys.starred, TTL_SHORT, () => client.getStarred());
  const owned = item.type === 'album' ? { kind: 'album' as const, id: item.album.id } : item.type === 'artist' ? { kind: 'artist' as const, id: item.artist.id } : null;
  const inLibrary =
    !!owned && starred.status === 'ready' && (owned.kind === 'album' ? starred.data.album : starred.data.artist).some((x) => x.id === owned.id);
  // Songs of the card, once "Add to a playlist" is chosen: the picker replaces the menu.
  const [picking, setPicking] = useState<Song[] | null>(null);

  const withSongs = (action: (songs: Song[]) => void, message: (n: number) => string) => async () => {
    onClose();
    try {
      const { songs } = await songsOf(item, list);
      if (!songs.length) return;
      action(songs);
      toast(message(songs.length));
    } catch {
      toast(tr.library.failed);
    }
  };
  const artistId = item.type === 'album' ? item.album.artistId : undefined;
  const pickPlaylist = async () => {
    try {
      const { songs } = await songsOf(item, list);
      if (songs.length) setPicking(songs);
      else onClose();
    } catch {
      onClose();
      toast(tr.library.failed);
    }
  };

  if (picking) return <SongsPlaylistPicker songs={picking} title={d.title} onClose={onClose} />;

  return (
    <MenuShell x={target.x} y={target.y} label={t.cardLabel(d.title)} onClose={onClose}>
      <MenuRow onClick={() => { onClose(); void play(item, list); }}>{t.play}</MenuRow>
      <MenuRow onClick={withSongs((songs) => songs.slice().reverse().forEach(playNext), t.willPlayNext)}>{tr.trackMenu.playNext}</MenuRow>
      <MenuRow onClick={withSongs((songs) => songs.forEach(addToQueue), t.added)}>{tr.trackMenu.addToQueue}</MenuRow>
      <MenuRow onClick={() => void pickPlaylist()}>{tr.trackMenu.addToPlaylist}…</MenuRow>
      {offlineSupported && item.type !== 'artist' && (
        <MenuRow onClick={withSongs((songs) => void downloadSongs(client, songs).then((n) => toast(tr.offline.done(n))), tr.offline.started)}>
          {tr.offline.download}
        </MenuRow>
      )}
      {owned && !isExternalId(owned.id) && starred.status === 'ready' && (
        <MenuRow
          onClick={() => {
            onClose();
            void actions.setInLibrary(owned.kind, owned.id, !inLibrary).then((ok) =>
              toast(ok ? (inLibrary ? tr.library.removedFromLibrary : tr.library.addedToLibrary) : tr.library.failed),
            );
          }}>
          {inLibrary ? tr.library.removeFromLibrary : tr.library.addToLibrary}
        </MenuRow>
      )}
      {entry && (
        <MenuRow onClick={() => { onClose(); toast(togglePinned(entry) ? tr.library.pinnedToast : tr.library.unpinnedToast); }}>
          {pinned.includes(entry) ? tr.library.unpin : tr.library.pin}
        </MenuRow>
      )}
      {(openTo || artistId) && <div className="menu-separator" />}
      {openTo && <MenuRow onClick={() => { onClose(); navigate(openTo); }}>{t.open}</MenuRow>}
      {artistId && <MenuRow onClick={() => { onClose(); navigate(`/artist/${artistId}`); }}>{tr.trackMenu.goToArtist}</MenuRow>}
    </MenuShell>
  );
}

/** Right click on a card or a tile: its menu (the track menu for a song). */
export function useCardMenu(item: CardItem, list?: Song[]): { onContextMenu: (e: MouseEvent) => void; menu: ReactNode } {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const onContextMenu = (e: MouseEvent) => {
    if (claimContextMenu(e)) setAt({ x: e.clientX, y: e.clientY });
  };
  const close = () => setAt(null);
  // In the page body: a card's hover effects must not move a fixed menu.
  const menu = !at
    ? null
    : createPortal(
        item.type === 'song' ? (
          <TrackMenu target={{ song: item.song, x: at.x, y: at.y }} onClose={close} />
        ) : (
          <CardMenu target={{ item, list, x: at.x, y: at.y }} onClose={close} />
        ),
        document.body,
      );
  return { onContextMenu, menu };
}

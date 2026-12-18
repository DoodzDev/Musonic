/**
 * @file TrackTable.tsx
 * @description Track list used by playlist, album, artist, liked, genre and
 *   search pages. Like the mobile app, a heart shows the liked tracks and a
 *   "+" / "✓" whether the track is in one of the user's playlists. Long lists
 *   (My Music…) build only the rows on screen (`useWindowedRows`). On a phone a row
 *   is cover, titles, heart and "⋯", and a tap plays it (no double click on touch).
 * @author DoodzProg
 * @version 0.5.0
 * @license CC-BY-NC-4.0
 */

import { useRef, useState } from 'react';
import type { Song } from '@musonic/core';
import { Link } from 'react-router';
import { tr } from '../i18n/index.ts';
import { formatTime } from '../lib/format.ts';
import { usePlayer } from '../player/PlayerContext.tsx';
import { Cover } from './Cover.tsx';
import { Equalizer } from './Equalizer.tsx';
import { ClockIcon } from './Icons.tsx';
import { AddToPlaylistButton } from './AddToPlaylistButton.tsx';
import { LikeButton } from './LikeButton.tsx';
import { PlaylistPicker } from './PlaylistPicker.tsx';
import { claimContextMenu } from '../player/contextMenu.ts';
import { usePlaylistMembership } from '../player/usePlaylistMembership.ts';
import { PlayIcon } from './icons/PlayIcon.tsx';
import { DotsHorizontalIcon } from './icons/DotsHorizontalIcon.tsx';
import { TrackMenu, type TrackMenuTarget } from './TrackMenu.tsx';
import { useIsPhone } from '../hooks/useIsPhone.ts';
import { useWindowedRows } from '../hooks/useWindowedRows.ts';
import { Icon } from '@musonic/icons';
import { downloading, downloads, downloadSongs, offlineSupported } from '../lib/offline.ts';
import { DownloadIcon } from './icons/DownloadIcon.tsx';
import { useApp } from '../context/AppContext.tsx';
import { toast } from '../lib/toast.ts';

interface Props {
  songs: Song[];
  /** Queue source id, e.g. `album:12`, to highlight the playing row only in its own context. */
  sourceId: string;
  label: string;
  showAlbum?: boolean;
  showCover?: boolean;
  /** Album pages number tracks with their track number. */
  numbering?: 'index' | 'track';
  /** Set on a playlist page: the menu can remove a track from it. */
  playlistId?: string;
  /** Album pages: rows by the album's own artist show the title alone, as in the app. */
  albumArtist?: string;
  /** Artist pages: rows by this artist show their album under the title, as in the app. */
  pageArtist?: string;
}

const t = tr.table;
/** Height of a song row (`.track-row` in index.css). */
const ROW_HEIGHT = 60;

export function TrackTable({ songs, sourceId, label, showAlbum = true, showCover = true, numbering = 'index', playlistId, albumArtist, pageArtist }: Props) {
  const [menu, setMenu] = useState<TrackMenuTarget | null>(null);
  const membership = usePlaylistMembership();
  const [picker, setPicker] = useState<Song | null>(null);
  const openMenu = (song: Song, index: number, x: number, y: number) =>
    setMenu({ song, x, y, playlistId, playlistIndex: playlistId ? index : undefined });
  const { playSongs, current, sourceId: playingSource, playing } = usePlayer();
  const playingId = playingSource === sourceId ? current?.id : undefined;
  const columns = (showAlbum ? 'cols-4' : 'cols-3') + (showCover ? '' : ' no-cover');
  const phone = useIsPhone();
  const body = useRef<HTMLDivElement>(null);
  const [start, end] = useWindowedRows(songs.length, ROW_HEIGHT, body);
  // Songs kept in this browser get the app's green mark before the artist.
  const kept = new Set(downloads.use().map((s) => s.id));
  // Album pages on a phone: a Download button on each row, after the heart and add (the app's row).
  const { client } = useApp();
  const busy = downloading.use();
  const rowActions = phone && (!!albumArtist || !!pageArtist);
  const rowDownload = rowActions && offlineSupported;

  return (
    <div className="table-scroll">
      <div role="table" aria-label={label} className={`track-table ${columns}${rowActions ? ' has-actions' : ''}${rowDownload ? ' has-dl' : ''}`}>
        <div role="row" className="track-row track-head">
          <span role="columnheader" className="c-index">{t.index}</span>
          <span role="columnheader">{t.title}</span>
          {showAlbum && <span role="columnheader" className="c-album">{t.album}</span>}
          <span role="columnheader" className="c-add" />
          <span role="columnheader" className="c-like" />
          <span role="columnheader" className="c-duration" aria-label={t.duration}><ClockIcon /></span>
          <span role="columnheader" className="c-more" />
        </div>
        <div ref={body} className="track-body" role="presentation">
        {start > 0 && <div role="presentation" style={{ height: start * ROW_HEIGHT }} />}
        {songs.slice(start, end).map((song, offset) => {
          const i = start + offset;
          const isCurrent = song.id === playingId;
          const play = () => playSongs(songs, i, sourceId, label);
          return (
            <div
              key={`${song.id}-${i}`}
              role="row"
              className={'track-row' + (isCurrent ? ' is-current' : '') + (menu?.song === song ? ' is-menu' : '')}
              onDoubleClick={play}
              onClick={(e) => {
                // A tap on the artist or album link, or on a button, does its own thing.
                if (phone && !(e.target as Element).closest('a, button')) play();
              }}
              onContextMenu={(e) => {
                if (claimContextMenu(e)) openMenu(song, i, e.clientX, e.clientY);
              }}>
              <span role="cell" className="c-index">
                {isCurrent ? (
                  <span className="num"><Equalizer playing={playing} label={t.nowPlaying} /></span>
                ) : (
                  <span className="num">{numbering === 'track' ? (song.track ?? i + 1) : i + 1}</span>
                )}
                <button type="button" className="row-play" onClick={play} aria-label={t.playTrack(song.title)}>
                  <PlayIcon size={14} color="currentColor" />
                </button>
              </span>
              <span role="cell" className="c-title">
                {showCover && <Cover coverArt={song.coverArt} size={42} className="cover-42" />}
                <span className="item-text">
                  <span className={'item-title' + (isCurrent ? ' is-playing' : '')}>{song.title}</span>
                  <span
                    className={
                      'item-sub-row' +
                      (((albumArtist && song.artist === albumArtist) || (pageArtist && song.artist === pageArtist && song.album === song.title)) && !kept.has(song.id)
                        ? ' is-album-artist'
                        : '')
                    }>
                    {kept.has(song.id) && <Icon name="download-status" size={14} className="dl-mark" aria-label={tr.offline.kept} />}
                    {phone && pageArtist && song.artist === pageArtist && song.album ? (
                      song.albumId ? (
                        <Link to={`/album/${song.albumId}`} className="item-sub link">{song.album}</Link>
                      ) : (
                        <span className="item-sub">{song.album}</span>
                      )
                    ) : song.artistId ? (
                      <Link to={`/artist/${song.artistId}`} className="item-sub link">{song.artist}</Link>
                    ) : (
                      <span className="item-sub">{song.artist}</span>
                    )}
                  </span>
                </span>
              </span>
              {showAlbum && (
                <span role="cell" className="c-album">
                  {song.albumId ? (
                    <Link to={`/album/${song.albumId}`} className="item-sub link">{song.album}</Link>
                  ) : (
                    <span className="item-sub">{song.album}</span>
                  )}
                </span>
              )}
              <span role="cell" className="c-add">
                <AddToPlaylistButton inPlaylist={!!membership?.get(song.id)?.size} onOpen={() => setPicker(song)} />
              </span>
              <span role="cell" className="c-like">
                <LikeButton song={song} />
              </span>
              {rowDownload && (
                <span role="cell" className="c-dl">
                  {kept.has(song.id) ? (
                    <span className="row-dl is-kept" aria-label={tr.offline.kept} title={tr.offline.kept}>
                      <Icon name="download-status" size={20} />
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="icon-btn row-dl"
                      disabled={busy.includes(song.id)}
                      aria-label={tr.offline.download}
                      title={tr.offline.download}
                      onClick={(e) => {
                        e.stopPropagation();
                        void downloadSongs(client, [song]).then((n) => toast(tr.offline.done(n)));
                      }}>
                      <DownloadIcon size={20} />
                    </button>
                  )}
                </span>
              )}
              <span role="cell" className="c-duration item-sub">{formatTime(song.duration)}</span>
              <span role="cell" className="c-more">
                <button
                  type="button"
                  className="icon-btn row-more"
                  aria-label={tr.trackMenu.label(song.title)}
                  title={tr.trackMenu.more}
                  onClick={(e) => {
                    const box = e.currentTarget.getBoundingClientRect();
                    openMenu(song, i, box.right - 200, box.bottom + 4);
                  }}>
                  <DotsHorizontalIcon size={18} />
                </button>
              </span>
            </div>
          );
        })}
        {end < songs.length && <div role="presentation" style={{ height: (songs.length - end) * ROW_HEIGHT }} />}
        </div>
      </div>
      {menu && <TrackMenu target={menu} onClose={() => setMenu(null)} />}
      {picker && <PlaylistPicker song={picker} onClose={() => setPicker(null)} />}
    </div>
  );
}

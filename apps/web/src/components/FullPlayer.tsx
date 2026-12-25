/**
 * @file FullPlayer.tsx
 * @description Full-screen player over the app, like the mobile one: blurred
 *   cover as the background, large cover, title, artist, like, progress,
 *   controls and volume, with the synced lyrics beside the cover (can be
 *   hidden). Can also take the whole screen (browser full screen) and open the
 *   mini player. Escape or the chevron closes it. On a phone: the cover fills the
 *   width, the lyrics or the queue take its place, a row of secondary buttons
 *   (lyrics, devices, sleep timer, queue) replaces the volume, and swiping down
 *   on the cover or the header closes it.
 * @author DoodzProg
 * @version 0.3.0
 * @license CC-BY-NC-4.0
 */

import { waveform } from '../player/prefs.ts';
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import type { Song } from '@musonic/core';
import { useApp } from '../context/AppContext.tsx';
import { useIsPhone } from '../hooks/useIsPhone.ts';
import { tr } from '../i18n/index.ts';
import { usePlayer } from '../player/PlayerContext.tsx';
import { useLyrics } from '../player/useLyrics.ts';
import { colors } from '../theme/tokens.ts';
import { ConnectButton } from './ConnectButton.tsx';
import { Cover } from './Cover.tsx';
import { FullscreenIcon, MiniPlayerIcon } from './Icons.tsx';
import { LyricsView } from './LyricsView.tsx';
import { NowPlayingActions, NowPlayingMore } from './NowPlayingActions.tsx';
import { QueuePanel } from './QueuePanel.tsx';
import { SleepTimerButton } from './SleepTimerButton.tsx';
import { QualityBadge } from './DetailActions.tsx';
import { qualityLabel } from '../lib/quality.ts';
import { isEpisode } from '../lib/podcasts.ts';
import { useTransport } from '../player/transport.ts';
import { RepeatIcon } from './icons/RepeatIcon.tsx';
import { ShuffleIcon } from './icons/ShuffleIcon.tsx';
import { ProgressBar, TransportButtons, VolumeControl } from './PlayerControls.tsx';
import { ChevronDownIcon } from './icons/ChevronDownIcon.tsx';
import { LyricsIcon } from './icons/LyricsIcon.tsx';
import { QueueIcon } from './icons/QueueIcon.tsx';

const t = tr.player;
/** Kind of source of the queue (`album:12`, `liked`…), for the phone header's top line. */
function contextOf(sourceId: string | null): string {
  if (!sourceId) return 'other';
  if (sourceId.startsWith('playlist:')) return 'playlist';
  if (sourceId.startsWith('album:')) return 'album';
  if (sourceId.startsWith('artist:')) return 'artist';
  if (sourceId.startsWith('mix')) return 'mix';
  if (sourceId === 'liked') return 'liked';
  if (sourceId === 'mymusic') return 'library';
  if (sourceId.startsWith('search')) return 'search';
  if (sourceId.startsWith('recommend')) return 'recommendations';
  return 'other';
}

const LYRICS_KEY = 'musonic.fullPlayerLyrics';
/** Finger travel (px) down that closes the player on a phone. */
const SWIPE_CLOSE = 80;

interface Props {
  onClose: () => void;
  onToggleMini: (() => void) | null;
  miniOpen: boolean;
}

function readShowLyrics(): boolean {
  try {
    return localStorage.getItem(LYRICS_KEY) !== '0';
  } catch {
    return true;
  }
}

/** Artist of the song playing: opens their page, and the player steps aside (their page may already be the one behind it). */
function ArtistName({ song, onOpen }: { song: Song; onOpen: () => void }) {
  if (!song.artistId) return <span className="full-artist">{song.artist}</span>;
  return <Link to={`/artist/${song.artistId}`} className="full-artist link" onClick={onOpen}>{song.artist}</Link>;
}

export function FullPlayer({ onClose, onToggleMini, miniOpen }: Props) {
  const { client } = useApp();
  const player = usePlayer();
  const { current: song, panel } = player;
  const phone = useIsPhone();
  const transport = useTransport();
  const wave = waveform.use();
  // "Go to the album / artist" from its menu opens a page: the player steps aside, as in the app.
  const { pathname } = useLocation();
  const openedOn = useRef(pathname);
  useEffect(() => {
    if (pathname !== openedOn.current) onClose();
  }, [pathname, onClose]);
  const lyrics = useLyrics(song);
  const swipeFrom = useRef<number | null>(null);
  const [showLyrics, setShowLyrics] = useState(readShowLyrics);
  const [fullscreen, setFullscreen] = useState(() => !!document.fullscreenElement);
  const lines = lyrics.status === 'ready' ? lyrics.data : null;

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && !document.fullscreenElement) onClose();
    }
    const onFullscreen = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFullscreen);
    };
  }, [onClose]);

  // Leaving the player also leaves the browser full screen.
  useEffect(() => () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
  }, []);

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    else document.documentElement.requestFullscreen().catch(() => undefined);
  }

  function toggleLyrics() {
    const next = !showLyrics;
    setShowLyrics(next);
    try {
      localStorage.setItem(LYRICS_KEY, next ? '1' : '0');
    } catch {
      // Preference only.
    }
  }

  const swipe = {
    onPointerDown: (e: PointerEvent) => {
      swipeFrom.current = e.clientY;
    },
    onPointerUp: (e: PointerEvent) => {
      if (swipeFrom.current !== null && e.clientY - swipeFrom.current > SWIPE_CLOSE) onClose();
      swipeFrom.current = null;
    },
    onPointerCancel: () => {
      swipeFrom.current = null;
    },
  };

  const lyricsBody = (
    <>
      {lyrics.status === 'loading' && <p className="full-lyrics-note">{tr.page.loading}</p>}
      {lyrics.status !== 'loading' && !lines?.line.length && <p className="full-lyrics-note">{tr.lyrics.none}</p>}
      {lines && lines.line.length > 0 && <LyricsView lyrics={lines} className="lyrics-full" />}
    </>
  );

  if (phone) {
    const quality = song ? qualityLabel(song) : null;
    const episode = isEpisode(song?.id);
    const panelButton = (which: 'lyrics' | 'queue', label: string, icon: (color: string) => ReactNode) => (
      <button
        type="button"
        className={'icon-btn full-icon icon-mode' + (panel === which ? ' is-on' : '')}
        onClick={() => player.togglePanel(which)}
        aria-label={label}
        aria-pressed={panel === which}>
        {icon(panel === which ? colors.accent : 'currentColor')}
      </button>
    );
    return (
      <div className="full is-phone" role="dialog" aria-modal="true" aria-label={t.fullTitle}>
        {song?.coverArt && (
          <div className="full-backdrop" aria-hidden="true">
            <img src={client.coverArtUrl(song.coverArt, 128)} alt="" />
          </div>
        )}
        <div className="full-veil" aria-hidden="true" />

        <header className="full-top" {...swipe}>
          <span className="full-handle" aria-hidden="true" />
          <button type="button" className="icon-btn full-icon" onClick={onClose} aria-label={t.collapse}>
            <ChevronDownIcon size={26} />
          </button>
          {/* As the app: where it plays from (or on which device), then the album. */}
          <span className="full-head">
            <span className={'full-head-sub' + (transport.remoteDevice ? ' is-remote' : '')}>
              {transport.remoteDevice ? tr.connect.playingOn(transport.remoteDevice.name) : t.context[contextOf(player.sourceId)]}
            </span>
            <span className="full-head-title">{panel === 'lyrics' ? t.lyrics : panel === 'queue' ? t.queue : song?.album || tr.library.title}</span>
          </span>
          <NowPlayingMore song={song ?? undefined} size={24} className="icon-btn full-icon" />
        </header>

        <div className="full-body">
          {panel === 'queue' ? (
            <div className="full-panel"><QueuePanel /></div>
          ) : panel === 'lyrics' ? (
            <div className="full-lyrics">{lyricsBody}</div>
          ) : (
            <div className="full-art" {...swipe}>
              <Cover coverArt={song?.coverArt} size={600} className="full-cover" eager />
            </div>
          )}
        </div>

        <footer className="full-bottom">
          <div className="full-meta">
            <span className="item-text">
              <span className="full-title">{song ? song.title : t.idle}</span>
              {song && <ArtistName song={song} onOpen={onClose} />}
            </span>
            <span className="full-actions">
              <NowPlayingActions song={song ?? undefined} size={20} className="icon-btn full-icon" />
            </span>
          </div>
          <ProgressBar wave={wave} center={quality && <QualityBadge label={quality} />} />
          <TransportButtons modes={false} bare />
          {/* The app's bottom row: devices, lyrics, shuffle, repeat (an episode: speed), queue. */}
          <div className="full-secondary">
            <ConnectButton size={22} className="icon-btn full-icon icon-mode" />
            {panelButton('lyrics', t.lyrics, (c) => <LyricsIcon size={22} color={c} />)}
            {!transport.remoteDevice && (episode ? (
              <button type="button" className="icon-btn full-icon icon-mode full-speed" onClick={transport.cycleSpeed} aria-label={`${tr.podcasts.speed} : ${transport.speed}×`}>
                {transport.speed.toLocaleString()}×
              </button>
            ) : (
              <>
                <button type="button" className="icon-btn full-icon icon-mode" onClick={player.cycleShuffle} aria-label={t.shuffle[player.modes.shuffle]} aria-pressed={player.modes.shuffle !== 'off'}>
                  <ShuffleIcon mode={player.modes.shuffle} size={22} />
                </button>
                <button type="button" className="icon-btn full-icon icon-mode" onClick={player.cycleRepeat} aria-label={t.repeat[player.modes.repeat]} aria-pressed={player.modes.repeat !== 'none'}>
                  <RepeatIcon mode={player.modes.repeat} size={22} />
                </button>
              </>
            ))}
            {panelButton('queue', t.queue, (c) => <QueueIcon size={22} color={c} />)}
          </div>
        </footer>
      </div>
    );
  }

  return (
    <div className="full" role="dialog" aria-modal="true" aria-label={t.fullTitle}>
      {song?.coverArt && (
        <div className="full-backdrop" aria-hidden="true">
          <img src={client.coverArtUrl(song.coverArt, 128)} alt="" />
        </div>
      )}
      <div className="full-veil" aria-hidden="true" />

      <header className="full-top">
        <button type="button" className="icon-btn full-icon" onClick={onClose} aria-label={t.collapse} title={`${t.collapse} (${t.keyEscape})`}>
          <ChevronDownIcon size={26} />
        </button>
        <span className="full-eyebrow">{t.fullTitle}</span>
        <span className="full-top-actions">
          {onToggleMini && (
            <button
              type="button"
              className={'icon-btn full-icon' + (miniOpen ? ' is-on' : '')}
              onClick={onToggleMini}
              aria-label={miniOpen ? t.miniClose : t.mini}
              title={miniOpen ? t.miniClose : t.mini}>
              <MiniPlayerIcon />
            </button>
          )}
          <button
            type="button"
            className="icon-btn full-icon"
            onClick={toggleFullscreen}
            aria-label={fullscreen ? t.fullscreenExit : t.fullscreen}
            title={fullscreen ? t.fullscreenExit : t.fullscreen}>
            <FullscreenIcon exit={fullscreen} />
          </button>
        </span>
      </header>

      <div className={'full-body' + (showLyrics ? ' with-lyrics' : '')}>
        <div className="full-art">
          <Cover coverArt={song?.coverArt} size={600} className="full-cover" eager />
        </div>
        {showLyrics && (
          <div className="full-lyrics">{lyricsBody}</div>
        )}
      </div>

      <footer className="full-bottom">
        <div className="full-meta">
          <span className="item-text">
            <span className="full-title">{song ? song.title : t.idle}</span>
            {song && <ArtistName song={song} onOpen={onClose} />}
          </span>
          <span className="full-actions">
            <NowPlayingActions song={song ?? undefined} size={24} className="icon-btn full-icon" />
            <NowPlayingMore song={song ?? undefined} size={24} className="icon-btn full-icon" />
          </span>
        </div>
        <ProgressBar wave={wave} />
        <div className="full-controls">
          <span className="full-side">
            <button
              type="button"
              className={'icon-btn full-icon icon-mode' + (showLyrics ? ' is-on' : '')}
              onClick={toggleLyrics}
              aria-label={t.lyrics}
              aria-pressed={showLyrics}
              title={t.lyrics}>
              <LyricsIcon size={22} color={showLyrics ? colors.accent : 'currentColor'} />
            </button>
            <SleepTimerButton size={22} className="icon-btn full-icon icon-mode" />
          </span>
          <TransportButtons size={1.4} />
          <span className="full-side full-volume">
            <VolumeControl />
          </span>
        </div>
      </footer>
    </div>
  );
}

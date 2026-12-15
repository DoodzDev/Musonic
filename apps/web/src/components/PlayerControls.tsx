/**
 * @file PlayerControls.tsx
 * @description Pieces shared by the player bar, the full-screen player and the
 *   mini player: transport buttons (shuffle, previous, play, next, repeat),
 *   progress bar with times, and volume.
 * @author DoodzProg
 * @version 0.2.0
 * @license CC-BY-NC-4.0
 */

import type { ReactNode } from 'react';
import { Waveform } from './Waveform.tsx';
import { tr } from '../i18n/index.ts';
import { isEpisode } from '../lib/podcasts.ts';
import { formatTime } from '../lib/format.ts';
import { useTransport } from '../player/transport.ts';
import { usePlayer } from '../player/PlayerContext.tsx';
import { usePosition } from '../player/position.ts';
import { VolumeIcon } from './Icons.tsx';
import { Slider } from './Slider.tsx';
import { NextIcon } from './icons/NextIcon.tsx';
import { PauseIcon } from './icons/PauseIcon.tsx';
import { PlayIcon } from './icons/PlayIcon.tsx';
import { PrevIcon } from './icons/PrevIcon.tsx';
import { RepeatIcon } from './icons/RepeatIcon.tsx';
import { ShuffleIcon } from './icons/ShuffleIcon.tsx';
import { useShowRemaining } from '../player/timeDisplay.ts';

const t = tr.player;

/** `size` scales the buttons: 1 = player bar, larger in the full-screen player. */
/** `bare`: the phone's full player, as the app: big icons without the round Play. */
export function TransportButtons({ size = 1, modes = true, bare = false }: { size?: number; modes?: boolean; bare?: boolean }) {
  const player = usePlayer();
  const transport = useTransport();
  const { current: song, hasNext, playing } = player;
  // Shuffle and repeat stay this browser's: not shown while controlling another device.
  modes = modes && !transport.remoteDevice;
  const shuffleLabel = t.shuffle[player.modes.shuffle];
  const repeatLabel = t.repeat[player.modes.repeat];
  const px = (n: number) => Math.round(n * size);
  const skipSize = bare ? 38 : px(24);
  const playSize = bare ? 54 : px(20);
  // A podcast episode: speed and short jumps instead of shuffle and repeat.
  const episode = isEpisode(song?.id);
  const p = tr.podcasts;

  return (
    <div className="player-controls" style={size !== 1 ? { gap: px(14) } : undefined}>
      {modes && episode && (
        <button type="button" className="ctrl ctrl-mode ctrl-text" onClick={transport.cycleSpeed} aria-label={`${p.speed} : ${transport.speed}×`} title={p.speed}>
          {transport.speed.toLocaleString()}×
        </button>
      )}
      {episode && (
        <button type="button" className="ctrl ctrl-text" onClick={() => transport.skipBy(-15)} aria-label={p.back15} title={p.back15}>−15</button>
      )}
      {modes && !episode && (
        <button type="button" className="ctrl ctrl-mode" onClick={player.cycleShuffle} aria-label={shuffleLabel} title={shuffleLabel}>
          <ShuffleIcon mode={player.modes.shuffle} size={px(20)} />
        </button>
      )}
      <button type="button" className="ctrl" onClick={transport.previous} disabled={!song} aria-label={t.previous} title={`${t.previous} (Ctrl ←)`}>
        <PrevIcon size={skipSize} />
      </button>
      <button
        type="button"
        className={'ctrl ctrl-main' + (bare ? ' is-bare' : '')}
        style={size !== 1 && !bare ? { width: px(40), height: px(40), borderRadius: px(20) } : undefined}
        onClick={transport.togglePlay}
        disabled={!song}
        aria-label={playing ? t.pause : t.play}
        title={`${playing ? t.pause : t.play} (${t.keySpace})`}>
        {playing ? <PauseIcon size={playSize} color="currentColor" /> : <PlayIcon size={playSize} color="currentColor" />}
      </button>
      <button type="button" className="ctrl" onClick={player.next} disabled={!hasNext} aria-label={t.next} title={`${t.next} (Ctrl →)`}>
        <NextIcon size={skipSize} />
      </button>
      {episode && (
        <button type="button" className="ctrl ctrl-text" onClick={() => transport.skipBy(30)} aria-label={p.forward30} title={p.forward30}>+30</button>
      )}
      {modes && !episode && (
        <button type="button" className="ctrl ctrl-mode" onClick={player.cycleRepeat} aria-label={repeatLabel} title={repeatLabel}>
          <RepeatIcon mode={player.modes.repeat} size={px(20)} />
        </button>
      )}
    </div>
  );
}

/** `center`: shown between the two times (the phone's full player: the format badge). */
export function ProgressBar({ times = true, wave = false, center }: { times?: boolean; wave?: boolean; center?: ReactNode }) {
  const { current: song } = usePlayer();
  const { duration, seek, position: remote } = useTransport();
  const local = usePosition();
  // Another device playing (Musonic Connect): its position, moving with it.
  const position = remote ?? local;
  const showRemaining = useShowRemaining();
  return (
    <div className={'progress' + (wave && song ? ' is-wave' : '')}>
      {times && <span className="time time-left">{formatTime(position)}</span>}
      {wave && song ? (
        <Waveform
          id={song.id}
          position={position}
          duration={duration}
          label={t.position}
          valueText={`${formatTime(position)} / ${formatTime(duration)}`}
          onSeek={seek}
        />
      ) : (
      <Slider
        value={position}
        max={duration}
        step={0.1}
        label={t.position}
        valueText={`${formatTime(position)} / ${formatTime(duration)}`}
        disabled={!song}
        onChange={seek}
      />
      )}
      {center && <span className="progress-center">{center}</span>}
      {times && <span className="time">{showRemaining ? `-${formatTime(Math.max(0, duration - position))}` : formatTime(duration)}</span>}
    </div>
  );
}

export function VolumeControl() {
  const { volume, muted, setVolume, setMuted } = useTransport();
  const shown = muted ? 0 : volume;
  return (
    <>
      <button type="button" className="icon-btn" onClick={() => setMuted(!muted)} aria-label={muted ? t.unmute : t.mute}>
        <VolumeIcon muted={muted || volume === 0} />
      </button>
      <Slider
        className="track-volume"
        value={shown}
        max={1}
        step={0.01}
        label={t.volume}
        valueText={`${Math.round(shown * 100)} %`}
        onChange={(v) => {
          setVolume(v);
          setMuted(false);
        }}
      />
      <span className="volume-pct" aria-hidden="true">{Math.round(shown * 100)} %</span>
    </>
  );
}

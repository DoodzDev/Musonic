/**
 * @file LyricsView.tsx
 * @description Lyrics lines. Synced lyrics highlight the line being sung and
 *   scroll to it; clicking a line seeks there. Plain lyrics are shown as text.
 *   Word-synced lyrics (lrc.red) fill each word of the line as it is sung, then
 *   credit lrc.red under the lines, as it asks. Used by the side panel and the
 *   full-screen player. While this browser controls another device (Musonic
 *   Connect), they follow that device's position and a click seeks it.
 * @author DoodzProg
 * @version 0.3.0
 * @license CC-BY-NC-4.0
 */

import { useEffect, useRef } from 'react';
import { LRC_RED_PAGE, positionOf, type LyricWord, type RemotePlayer, type StructuredLyrics } from '@musonic/core';
import { tr } from '../i18n/index.ts';
import { useConnect, useRemotePosition } from '../player/ConnectContext.ts';
import { usePlayer } from '../player/PlayerContext.tsx';
import { currentPosition, requestSeek, subscribePosition, usePosition } from '../player/position.ts';
import { useTransport } from '../player/transport.ts';

/** Musonic Connect: how often the lines read the position of the device playing elsewhere (ms). */
const REMOTE_TICK_MS = 250;

/** After a manual scroll, following resumes this long after the last wheel or touch move (ms). */
const RESUME_FOLLOW_MS = 2000;

interface Props {
  lyrics: StructuredLyrics;
  className?: string;
}

/**
 * The words of the line being sung. The position comes about four times a second: between two,
 * it runs on with the clock, so each word fills smoothly (one style change per frame, no render).
 */
function SungWords({ words, playing, remote }: { words: LyricWord[]; playing: boolean; remote: RemotePlayer | null }) {
  const spans = useRef<(HTMLSpanElement | null)[]>([]);
  useEffect(() => {
    let at = currentPosition();
    let since = performance.now();
    const unsubscribe = subscribePosition(() => {
      at = currentPosition();
      since = performance.now();
    });
    let frame = 0;
    const paint = () => {
      // The device playing elsewhere: its position already moves with the clock.
      const ms = remote ? positionOf(remote) : (at + (playing ? (performance.now() - since) / 1000 : 0)) * 1000;
      words.forEach((w, i) => {
        const el = spans.current[i];
        if (!el) return;
        const p = ms <= w.start ? 0 : ms >= w.end ? 1 : (ms - w.start) / Math.max(1, w.end - w.start);
        // −6 % … 106 %: the 12 % soft edge is wholly before the word at 0, wholly after it at 1.
        el.style.setProperty('--fill', `${Math.round((p * 112 - 6) * 10) / 10}%`);
      });
      if (playing) frame = requestAnimationFrame(paint);
    };
    paint();
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
    };
  }, [words, playing, remote]);
  return (
    <>
      {words.map((w, i) => (
        <span key={i} ref={(el) => void (spans.current[i] = el)} className="lyrics-word">
          {w.value}
        </span>
      ))}
    </>
  );
}

export function LyricsView({ lyrics, className }: Props) {
  const transport = useTransport();
  // Only under RemoteControl (full player): there the track shown is the remote one too.
  const remote = useConnect()?.elsewhere ?? null;
  const elsewhere = transport.remoteDevice && remote?.track ? remote : null;
  const remotePosition = useRemotePosition(elsewhere, REMOTE_TICK_MS);
  const localPosition = usePosition();
  const position = elsewhere ? remotePosition : localPosition;
  const { playing } = usePlayer();
  const seekTo = (seconds: number) => (elsewhere ? transport.seek(seconds) : requestSeek(seconds));
  const activeRef = useRef<HTMLButtonElement>(null);
  const { line: lines, synced } = lyrics;
  const ms = position * 1000;
  let active = -1;
  if (synced) for (let i = 0; i < lines.length && (lines[i].start ?? 0) <= ms; i++) active = i;
  const words = lines.some((l) => l.words);

  // Follows the line being sung, except while the user scrolls the lyrics by hand: it comes
  // back to the sung line RESUME_FOLLOW_MS after the last wheel turn or finger move.
  const following = useRef(true);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (following.current) activeRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [active]);
  useEffect(
    () => () => {
      if (resumeTimer.current) clearTimeout(resumeTimer.current);
    },
    [],
  );
  const onManualScroll = () => {
    following.current = false;
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    resumeTimer.current = setTimeout(() => {
      following.current = true;
      activeRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, RESUME_FOLLOW_MS);
  };

  return (
    <div
      onWheel={synced ? onManualScroll : undefined}
      onTouchMove={synced ? onManualScroll : undefined}
      className={'lyrics' + (synced ? ' is-synced' : '') + (words ? ' is-words' : '') + (className ? ` ${className}` : '')}>
      {lines.map((line, i) =>
        synced ? (
          <button
            key={i}
            type="button"
            ref={i === active ? activeRef : undefined}
            className={'lyrics-line' + (i === active ? ' is-active' : i < active ? ' is-past' : '')}
            onClick={() => seekTo((line.start ?? 0) / 1000)}>
            {i === active && line.words ? <SungWords words={line.words} playing={playing} remote={elsewhere} /> : line.value || '♪'}
          </button>
        ) : (
          <p key={i} className="lyrics-line">{line.value || ' '}</p>
        ),
      )}
      {lyrics.source === 'lrc.red' && (
        <a className="lyrics-credit" href={LRC_RED_PAGE} target="_blank" rel="noreferrer">
          {tr.lyrics.credit('lrc.red')}
        </a>
      )}
    </div>
  );
}

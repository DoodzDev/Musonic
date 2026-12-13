/**
 * @file Waveform.tsx
 * @description Waveform progress of the full player, the app's WaveformScrubber drawn the same
 *   way: 45 bars from the song id on a phone (the same shape for a song on every device; more
 *   along the same curve on a wider player), a fading
 *   reflection below, white up to the position, grey after; a range input on top seeks.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import { useEffect, useId, useMemo, useRef, useState } from 'react';

const BAR_COUNT = 45;
const WAVE_H = 60;
const BASELINE = 40;
const BAR_GAP = 2;
const MAX_BAR = 6;
/** Width per bar (bar and gap) on a phone: 45 bars across about 340 px. */
const PITCH = 7.6;

/** Same formula as the app (WaveformScrubber.generatePeaks). */
function peaks(id: string, count: number): number[] {
  const seed = id.split('').reduce((acc, c, i) => acc + c.charCodeAt(0) * (i + 1), 0);
  return Array.from({ length: count }, (_, i) => {
    const t = i / count;
    const v =
      0.5 * Math.sin(seed * 0.0013 + t * Math.PI * 5.7) +
      0.3 * Math.sin(seed * 0.0031 + t * Math.PI * 11.3 + 1.57) +
      0.2 * Math.sin(seed * 0.0071 + t * Math.PI * 19.7 + 3.14);
    return 0.08 + 0.92 * ((v + 1) / 2);
  });
}

function Bars({ list, active, mask, width }: { list: number[]; active: boolean; mask: string; width: number }) {
  const count = list.length;
  const bar = Math.min(MAX_BAR, Math.max(1, (width - BAR_GAP * (count - 1)) / count));
  const step = (width - bar) / (count - 1);
  const top = active ? '#ffffff' : 'rgba(255,255,255,0.3)';
  const refl = active ? 'rgba(255,255,255,0.4)' : 'rgba(83,83,83,0.4)';
  return (
    <>
      {list.map((p, i) => {
        const x = bar / 2 + i * step;
        return <line key={`t${i}`} x1={x} y1={BASELINE - 1} x2={x} y2={BASELINE - 1 - Math.max(2, p * 35)} stroke={top} strokeWidth={bar} strokeLinecap="round" />;
      })}
      <g mask={`url(#${mask})`}>
        {list.map((p, i) => {
          const x = bar / 2 + i * step;
          return <line key={`b${i}`} x1={x} y1={BASELINE + 1} x2={x} y2={BASELINE + 1 + Math.max(2, p * 25)} stroke={refl} strokeWidth={bar} strokeLinecap="round" />;
        })}
      </g>
    </>
  );
}

interface Props {
  id: string;
  position: number;
  duration: number;
  label: string;
  valueText: string;
  disabled?: boolean;
  onSeek: (seconds: number) => void;
}

export function Waveform({ id, position, duration, label, valueText, disabled, onSeek }: Props) {
  const uid = useId().replace(/:/g, '');
  // Drawn at its real width, as the app measures its own: round bar ends stay round.
  const box = useRef<HTMLDivElement>(null);
  const [WIDTH, setWidth] = useState(450);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && e.contentRect.width > 0 && setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // 45 bars as in the app on a phone; on a wider player more of them, along the same curve (the
  // shape is a smooth function of the position), so they keep the app's thickness.
  const count = Math.max(BAR_COUNT, Math.round(WIDTH / PITCH));
  const list = useMemo(() => peaks(id, count), [id, count]);
  const [dragging, setDragging] = useState<number | null>(null);
  const shown = dragging ?? position;
  const frac = duration > 0 ? Math.min(1, shown / duration) : 0;
  const defs = (
    <defs>
      <linearGradient id={`g${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0" stopColor="#fff" stopOpacity="1" />
        <stop offset="1" stopColor="#fff" stopOpacity="0" />
      </linearGradient>
      <mask id={`m${uid}`}>
        <rect x={0} y={BASELINE + 1} width={WIDTH} height={25} fill={`url(#g${uid})`} />
      </mask>
      <clipPath id={`c${uid}`}>
        <rect x={0} y={0} width={WIDTH * frac} height={WAVE_H} />
      </clipPath>
    </defs>
  );
  return (
    <div className="waveform" ref={box}>
      <svg viewBox={`0 0 ${WIDTH} ${WAVE_H}`} aria-hidden="true">
        {defs}
        <Bars list={list} active={false} mask={`m${uid}`} width={WIDTH} />
        <g clipPath={`url(#c${uid})`}>
          <Bars list={list} active mask={`m${uid}`} width={WIDTH} />
        </g>
      </svg>
      <input
        type="range"
        className="waveform-input"
        min={0}
        max={duration > 0 ? duration : 1}
        step={0.1}
        value={shown}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={valueText}
        onChange={(e) => setDragging(Number(e.target.value))}
        onPointerUp={(e) => {
          onSeek(Number((e.target as HTMLInputElement).value));
          setDragging(null);
        }}
        onKeyUp={(e) => {
          onSeek(Number((e.target as HTMLInputElement).value));
          setDragging(null);
        }}
      />
    </div>
  );
}

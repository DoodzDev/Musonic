/**
 * @file RecapPage.tsx
 * @description A month or year recap told in cards, one at a time (ADR-038), as in the app:
 *   each card goes on by itself after ~5 s (longer for lists); a click on the right goes on,
 *   on the left goes back, a long press holds it; ← → move, Space holds, Escape closes.
 *   Marked as seen in this browser once opened. Each card can be shared as a 9:16 image.
 * @author DoodzProg
 * @version 1.1.0
 * @license CC-BY-NC-4.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Icon } from '@musonic/icons';
import { recapCardDuration, recapCards, recapText, recapTitle, type ListeningStats, type RecapEntry, type RecapKind } from '@musonic/core';
import { RecapCard } from '../components/RecapCard.tsx';
import { CloseIcon } from '../components/icons/CloseIcon.tsx';
import { useApp } from '../context/AppContext.tsx';
import { lang } from '../i18n/index.ts';
import { markRecapSeen, useAccountRecaps } from '../lib/recaps.ts';
import { SHARE_FRAME_WIDTH, shareElement } from '../lib/shareImage.ts';
import { toast } from '../lib/toast.ts';

const text = recapText(lang);
/** Share of the width, on the left, that goes back. */
const BACK_ZONE = 0.3;
/** A press this long (ms) holds the card instead of moving. */
const HOLD_MS = 250;

export function RecapPage() {
  const { period = '' } = useParams();
  const { client } = useApp();
  const navigate = useNavigate();
  const kind: RecapKind = period.length === 4 ? 'year' : 'month';
  const { account, recaps } = useAccountRecaps();
  const known = recaps.find((r) => r.period === period);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; stats: ListeningStats | null } | null>(null);
  const [index, setIndex] = useState(0);
  const key = `${period}#${attempt}`;

  useEffect(() => {
    let live = true;
    client
      .getListeningStats(period)
      .then((s) => live && setResult({ key, stats: s }))
      .catch(() => live && setResult({ key, stats: null }));
    return () => {
      live = false;
    };
  }, [client, period, key]);

  const stats = result?.key === key ? result.stats : null;
  const failed = result?.key === key && !result.stats;
  const entry: RecapEntry = known ?? { period, kind, plays: stats?.totals.plays ?? 0, soFar: stats?.soFar ?? false };
  const cards = useMemo(() => (stats ? recapCards(stats, kind) : []), [stats, kind]);
  const title = recapTitle(entry, lang);
  // Opened from a link or reloaded, there is no page to go back to: Home then.
  const close = useCallback(() => {
    if ((window.history.state as { idx?: number } | null)?.idx) navigate(-1);
    else navigate('/', { replace: true });
  }, [navigate]);

  useEffect(() => {
    if (stats) markRecapSeen(account, known ?? { period, kind, plays: stats.totals.plays, soFar: stats.soFar });
  }, [stats, known, period, kind, account]);

  const lastIndex = cards.length - 1;
  const go = useCallback((delta: number) => setIndex((i) => Math.max(0, Math.min(lastIndex, i + delta))), [lastIndex, setIndex]);

  // Held by a long press or Space; also while an image is being made.
  const [held, setHeld] = useState(false);
  const [paused, setPaused] = useState(false);
  const downAt = useRef(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'Escape') close();
      else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      } else return;
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [go, close]);

  const card = cards[index];
  const last = index >= cards.length - 1;

  // The image to share is drawn only when asked, out of sight, in a 9:16 frame.
  const frame = useRef<HTMLDivElement>(null);
  const [sharing, setSharing] = useState(false);
  useEffect(() => {
    if (!sharing || !frame.current) return;
    let live = true;
    const node = frame.current;
    // A frame later, once the covers are laid out.
    const timer = setTimeout(() => {
      shareElement(node, `musonic-${period}-${index + 1}.png`, title)
        .then((how) => how === 'downloaded' && toast(text.saved))
        .catch(() => toast(text.shareFailed))
        .finally(() => live && setSharing(false));
    }, 100);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [sharing, period, index, title]);

  const running = !held && !paused && !sharing && !last;

  return (
    <div className="recap" role="dialog" aria-modal="true" aria-label={title}>
      <div className="recap-top">
        <div className="recap-progress" aria-label={card ? text.cardOf(index + 1, cards.length) : undefined}>
          {cards.map((c, i) => (
            <span key={`${c.type}-${i}`} className={i < index || (i === index && last) ? 'is-on' : ''}>
              {i === index && !last && (
                <span
                  key={index}
                  className="recap-progress-fill"
                  style={{ animationDuration: `${recapCardDuration(c)}ms`, animationPlayState: running ? 'running' : 'paused' }}
                  onAnimationEnd={() => go(1)}
                />
              )}
            </span>
          ))}
        </div>
        <button type="button" className="icon-btn" onClick={close} aria-label={text.close} title={text.close}>
          <CloseIcon size={18} />
        </button>
      </div>
      {card && stats ? (
        <div
          className="recap-stage"
          onPointerDown={() => {
            downAt.current = Date.now();
            setHeld(true);
          }}
          onPointerUp={() => setHeld(false)}
          onPointerLeave={() => setHeld(false)}
          onClick={(e) => {
            if (Date.now() - downAt.current > HOLD_MS) return;
            const box = e.currentTarget.getBoundingClientRect();
            go(e.clientX - box.left < box.width * BACK_ZONE ? -1 : 1);
          }}>
          <div key={index} className="recap-frame" aria-live="polite">
            <RecapCard card={card} kind={kind} title={title} tz={stats.tz} text={text} />
          </div>
          <button type="button" className="recap-nav recap-nav-prev" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); go(-1); }} disabled={index === 0} aria-label={text.previous} title={text.previous}>‹</button>
          <button type="button" className="recap-nav recap-nav-next" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); go(1); }} disabled={last} aria-label={text.next} title={text.next}>›</button>
        </div>
      ) : failed ? (
        <div className="recap-message">
          <p className="muted">{text.error}</p>
          <button type="button" className="btn-tinted" onClick={() => setAttempt((a) => a + 1)}>{text.retry}</button>
        </div>
      ) : (
        <div className="recap-message"><p className="muted">{text.loading}</p></div>
      )}
      {card && stats && (
        <div className="recap-bottom">
          <button type="button" className="btn-tinted btn-with-icon" onClick={() => setSharing(true)} disabled={sharing} aria-busy={sharing}>
            <Icon name="upload-arrow" size={18} /> {text.share}
          </button>
        </div>
      )}
      {sharing && card && stats && (
        <div className="recap-share-frame" ref={frame} style={{ width: SHARE_FRAME_WIDTH, height: (SHARE_FRAME_WIDTH * 16) / 9 }} aria-hidden="true">
          <div className="recap-share-card">
            <RecapCard card={card} kind={kind} title={title} tz={stats.tz} text={text} />
          </div>
          <span className="recap-share-brand">{`${title} · Musonic`}</span>
        </div>
      )}
    </div>
  );
}

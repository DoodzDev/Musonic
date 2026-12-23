/**
 * @file JamDialog.tsx
 * @description The host's side of a Jam (ADR-035): starts it, shows the QR code and the link
 *   guests open, says what they may do and who is there, and ends it.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Jam } from '@musonic/core';
import { useApp } from '../context/AppContext.tsx';
import { tr } from '../i18n/index.ts';
import { v1 } from '../lib/musonicApi.ts';
import { toast } from '../lib/toast.ts';
import { CloseIcon } from './icons/CloseIcon.tsx';

const t = tr.jam;
/** Guests come and go: read again while the dialog is open. */
const GUESTS_MS = 4000;

interface Code {
  link: string;
  size: number;
  path: string;
}

/** An address of the home network: guests elsewhere cannot open it. */
const isLocal = (url: string) => /^https?:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|[^/.]+(:|\/|$)|[^/]+\.(local|lan|home)(:|\/|$))/i.test(url);

export function JamDialog({ jam: known, onClose }: { jam: Jam | null; onClose: () => void }) {
  const { session } = useApp();
  // `known` comes with the live connection; the guests are read here.
  const [read, setRead] = useState<{ of: string; jam: Jam | null } | null>(null);
  // Read as null: it ended by itself (12 hours), which no event says.
  const jam = known && read?.of === known.code ? read.jam && { ...known, guests: read.jam.guests } : known;
  const [qr, setQr] = useState<Code | null>(null);
  const [failed, setFailed] = useState(false);
  const code = known?.code;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  useEffect(() => {
    if (!code) return;
    let alive = true;
    const ask = () =>
      void v1<{ jam: Jam | null }>(session, '/v1/me/jam')
        .then((r) => alive && setRead({ of: code, jam: r.jam }))
        .catch(() => {});
    void v1<Code>(session, `/v1/me/jam/qr?origin=${encodeURIComponent(session.baseUrl)}`)
      .then((r) => alive && setQr(r))
      .catch(() => alive && setFailed(true));
    ask();
    const id = setInterval(ask, GUESTS_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [session, code]);

  /** The answer comes back to every device, this one included, as a `jam` event. */
  const send = (init: { method: string; body?: unknown }) => {
    setFailed(false);
    v1(session, '/v1/me/jam', init).catch(() => setFailed(true));
  };
  const allow = (canAdd: boolean) => send({ method: 'PUT', body: { canAdd } });

  // On the body: inside the queue panel, the player would cover it.
  return createPortal(
    <div className="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={t.title}>
        <div className="dialog-head">
          <h2 className="dialog-title">{t.title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={tr.common.close} title={tr.common.close}>
            <CloseIcon size={18} />
          </button>
        </div>
        {!jam && <p className="muted">{t.help}</p>}
        {jam && qr && (
          <>
            <svg className="jam-qr" width={200} height={200} viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" role="img" aria-label={t.qr}>
              <path d={qr.path} fill="#000" />
            </svg>
            <span className="jam-link muted">{qr.link}</span>
            {isLocal(qr.link) && <p className="muted jam-link">{t.local}</p>}
            <div className="jam-buttons">
              <button type="button" className="btn-quiet" onClick={() => void navigator.clipboard?.writeText(qr.link).then(() => toast(t.copied))}>{t.copy}</button>
              {'share' in navigator && (
                <button type="button" className="btn-quiet" onClick={() => void navigator.share({ title: t.title, url: qr.link }).catch(() => {})}>{t.share}</button>
              )}
            </div>
          </>
        )}
        {jam && (
          <>
            <div className="jam-modes" role="radiogroup" aria-label={t.guestsMay}>
              {[true, false].map((canAdd) => (
                <button key={String(canAdd)} type="button" role="radio" aria-checked={jam.canAdd === canAdd} className={jam.canAdd === canAdd ? 'is-active' : ''} onClick={() => allow(canAdd)}>
                  {canAdd ? t.canAdd : t.viewOnly}
                </button>
              ))}
            </div>
            <div>
              <h3 className="section-label">{t.guests(jam.guests.length)}</h3>
              <ul className="jam-guests">
                {jam.guests.map((g, i) => (
                  <li key={i}>
                    <span>{g.name ?? t.guest}</span>
                    {g.added > 0 && <span className="muted">{t.added(g.added)}</span>}
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
        {failed && <p className="avatar-error" role="alert">{t.failed}</p>}
        <div className="dialog-actions">
          {jam ? (
            <button type="button" className="btn-quiet" onClick={() => send({ method: 'DELETE' })}>{t.end}</button>
          ) : (
            <button type="button" className="btn-primary" onClick={() => allow(true)}>{t.start}</button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

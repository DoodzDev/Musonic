/**
 * @file AvatarDialog.tsx
 * @description Choosing the account's avatar (ADR-039): one or two letters, or a musical
 *   motif, on one of six colours, with a live preview. Saved on Musonic Server, so the
 *   app and the other browsers of the account show the same one. "Default" goes back
 *   to the initial on orange.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import { useEffect, useState } from 'react';
import {
  AVATAR_COLORS,
  AVATAR_COLOR_NAMES,
  AVATAR_MOTIFS,
  AVATAR_MOTIF_NAMES,
  cleanLetters,
  initialOf,
  type Avatar,
  type AvatarColor,
  type AvatarMotif,
} from '@musonic/core';
import { useApp } from '../context/AppContext.tsx';
import { tr } from '../i18n/index.ts';
import { saveAvatar } from '../lib/avatar.ts';
import { AccountAvatar } from './AccountAvatar.tsx';
import { CloseIcon } from './icons/CloseIcon.tsx';

const t = tr.avatar;

export function AvatarDialog({ avatar, onClose }: { avatar: Avatar | null; onClose: () => void }) {
  const { session } = useApp();
  const [kind, setKind] = useState<'letter' | 'motif'>(avatar?.kind === 'motif' ? 'motif' : 'letter');
  const [letter, setLetter] = useState(avatar?.letter ?? initialOf(session.username));
  const [color, setColor] = useState<AvatarColor>((avatar?.color as AvatarColor) in AVATAR_COLORS ? (avatar?.color as AvatarColor) : 'orange');
  const [motif, setMotif] = useState<AvatarMotif>((avatar?.motif as AvatarMotif) in AVATAR_MOTIFS ? (avatar?.motif as AvatarMotif) : 'note');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const draft: Avatar = { kind, letter: letter || initialOf(session.username), color, ...(kind === 'motif' ? { motif } : {}) };

  async function save(next: Avatar | null) {
    setBusy(true);
    setFailed(false);
    try {
      await saveAvatar(session, next);
      onClose();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <div className="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog avatar-dialog" role="dialog" aria-modal="true" aria-label={t.title}>
        <div className="dialog-head">
          <h2 className="dialog-title">{t.title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={tr.common.close} title={tr.common.close}>
            <CloseIcon size={18} />
          </button>
        </div>

        <div className="avatar-preview">
          <AccountAvatar name={session.username} size={112} avatar={draft} />
        </div>

        <div className="chips avatar-kinds" role="radiogroup" aria-label={t.kind}>
          {(['letter', 'motif'] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={'chip' + (kind === k ? ' is-on' : '')} onClick={() => setKind(k)}>
              {k === 'letter' ? t.letters : t.motif}
            </button>
          ))}
        </div>

        {kind === 'letter' ? (
          <label className="field-label">
            <span>{t.letters}</span>
            <span className="field">
              <input className="avatar-letters" value={letter} maxLength={4} autoComplete="off" spellCheck={false} onChange={(e) => setLetter(cleanLetters(e.target.value))} aria-describedby="avatar-letters-hint" />
            </span>
            <span id="avatar-letters-hint" className="avatar-hint">{t.lettersHint}</span>
          </label>
        ) : (
          <div className="avatar-field">
            <span className="avatar-label">{t.motif}</span>
            <div className="avatar-motifs" role="radiogroup" aria-label={t.motif}>
              {AVATAR_MOTIF_NAMES.map((m) => (
                <button key={m} type="button" role="radio" aria-checked={motif === m} aria-label={t.motifs[m]} title={t.motifs[m]} className={'avatar-motif' + (motif === m ? ' is-on' : '')} onClick={() => setMotif(m)}>
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    {AVATAR_MOTIFS[m].map((d) => (
                      <path key={d} d={d} />
                    ))}
                  </svg>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="avatar-field">
          <span className="avatar-label">{t.color}</span>
          <div className="avatar-colors" role="radiogroup" aria-label={t.color}>
            {AVATAR_COLOR_NAMES.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={t.colors[c]} title={t.colors[c]} className={'avatar-color' + (color === c ? ' is-on' : '')} style={{ background: AVATAR_COLORS[c].background }} onClick={() => setColor(c)} />
            ))}
          </div>
        </div>

        {failed && <p className="avatar-error" role="alert">{t.failed}</p>}

        <div className="dialog-actions">
          <button type="button" className="btn-quiet" disabled={busy || !avatar} onClick={() => void save(null)}>{t.reset}</button>
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void save(draft)}>{t.save}</button>
        </div>
      </div>
    </div>
  );
}

/**
 * @file PlaylistMembersDialog.tsx
 * @description Members of a shared playlist (ADR-034): the owner invites accounts of the
 *   server by their name and removes them; a member sees who is in, and can leave.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PlaylistMember, PlaylistMembers } from '@musonic/core';
import { useApp } from '../context/AppContext.tsx';
import { tr } from '../i18n/index.ts';
import { ApiError, v1 } from '../lib/musonicApi.ts';
import { AccountAvatar } from './AccountAvatar.tsx';
import { CloseIcon } from './icons/CloseIcon.tsx';
import { MinusCircleIcon } from './icons/MinusCircleIcon.tsx';

const t = tr.playlistMembers;

interface Props {
  playlistId: string;
  /** The account owns the playlist: it invites and removes. */
  owner: boolean;
  /** Members changed: the playlist is read again. */
  onChanged: () => void;
  /** The account left the playlist. */
  onLeft: () => void;
  onClose: () => void;
}

export function PlaylistMembersDialog({ playlistId, owner, onChanged, onLeft, onClose }: Props) {
  const { session } = useApp();
  const [list, setList] = useState<PlaylistMembers | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const path = `/v1/playlists/${encodeURIComponent(playlistId)}/members`;

  useEffect(() => {
    let alive = true;
    v1<PlaylistMembers>(session, path)
      .then((l) => alive && setList(l))
      .catch(() => alive && setError(t.failed));
    return () => {
      alive = false;
    };
  }, [session, path]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function run(request: Promise<PlaylistMembers>, then: (l: PlaylistMembers) => void) {
    setBusy(true);
    setError(null);
    try {
      const next = await request;
      then(next);
      onChanged();
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      setError(status === 422 ? t.unknown : status === 403 ? t.notAllowed : t.failed);
    } finally {
      setBusy(false);
    }
  }
  const invite = () =>
    run(v1<PlaylistMembers>(session, path, { method: 'PUT', body: { username: name.trim() } }), (l) => {
      setList(l);
      setName('');
    });
  const remove = (m: PlaylistMember) => run(v1<PlaylistMembers>(session, `${path}/${encodeURIComponent(m.id)}`, { method: 'DELETE' }), setList);
  const me = list?.members.find((m) => m.username === session.username);

  const row = (m: PlaylistMember, note: string | null) => (
    <li key={m.id} className="picker-row member-row">
      <AccountAvatar name={m.username} size={40} avatar={m.avatar} />
      <span className="item-text">
        <span className="item-title">{m.displayName || m.username}</span>
        {note && <span className="item-sub">{note}</span>}
      </span>
      {owner && !note && (
        <button type="button" className="icon-btn" disabled={busy} onClick={() => void remove(m)} aria-label={t.remove(m.username)} title={t.remove(m.username)}>
          <MinusCircleIcon size={22} />
        </button>
      )}
    </li>
  );

  // On the body: inside the page, a phone's bottom bar would cover it.
  return createPortal(
    <div className="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog picker" role="dialog" aria-modal="true" aria-label={t.title}>
        <div className="dialog-head">
          <h2 className="dialog-title">{t.title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={tr.common.close} title={tr.common.close}>
            <CloseIcon size={18} />
          </button>
        </div>
        {owner && (
          <form
            className="member-invite"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim() && !busy) void invite();
            }}>
            <p className="muted">{t.help}</p>
            <label className="field-label">
              <span>{t.name}</span>
              <span className="member-field">
                <span className="field">
                  <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} />
                </span>
                <button type="submit" className="btn-primary" disabled={!name.trim() || busy}>{t.invite}</button>
              </span>
            </label>
          </form>
        )}
        {error && <p className="avatar-error" role="alert">{error}</p>}
        {list && (
          <ul className="picker-list">
            {row(list.owner, t.owner)}
            {list.members.map((m) => row(m, null))}
          </ul>
        )}
        {!owner && me && (
          <div className="dialog-actions">
            <button type="button" className="btn-quiet" disabled={busy} onClick={() => void run(v1<PlaylistMembers>(session, `${path}/${encodeURIComponent(me.id)}`, { method: 'DELETE' }), onLeft)}>
              {t.leave}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

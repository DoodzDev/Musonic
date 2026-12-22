/**
 * @file ProfileMenu.tsx
 * @description Account avatar (orange, like the mobile app) opening the profile
 *   menu: account and server, switch account, settings, about links and log
 *   out. Sits at the top right of the page; the menu opens below it, always
 *   inside the window. Closes on Escape or a click outside. The one entry point
 *   (ADR-039): no separate settings button, on the phone either. The account's
 *   own avatar (letters or motif, colour) is chosen from the menu's head.
 * @author DoodzProg
 * @version 0.5.0
 * @license CC-BY-NC-4.0
 */

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { useApp } from '../context/AppContext.tsx';
import { tr } from '../i18n/index.ts';
import { SettingsDialog } from './SettingsDialog.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { CloseIcon } from './icons/CloseIcon.tsx';
import { ChevronDownIcon } from './icons/ChevronDownIcon.tsx';
import { useIsPhone } from '../hooks/useIsPhone.ts';
import { refreshRecaps, useAccountRecaps } from '../lib/recaps.ts';
import { refreshAvatar, useAccountAvatar } from '../lib/avatar.ts';
import { AccountAvatar } from './AccountAvatar.tsx';
import { AvatarDialog } from './AvatarDialog.tsx';

const Chevron = () => <span className="chevron-right"><ChevronDownIcon size={16} /></span>;

const t = tr.profile;
const MENU_WIDTH = 280;

function serverName(baseUrl: string): string {
  if (!baseUrl) return window.location.host;
  try {
    return new URL(baseUrl).host;
  } catch {
    return baseUrl;
  }
}

function LinkRow({ href, label }: { href: string; label: string }) {
  return (
    <a className="menu-row" href={href} target="_blank" rel="noreferrer">
      <span>{label}</span>
      <Chevron />
    </a>
  );
}

/** About: the version, the project's and the creator's websites. */
function AboutDialog({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={t.about}>
        <div className="dialog-head">
          <h2 className="dialog-title">{t.about}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={tr.common.close} title={tr.common.close}>
            <CloseIcon size={18} />
          </button>
        </div>
        <div className="menu-group">
          <div className="menu-row">
            <span>{t.version}</span>
            <span className="menu-value">Musonic Web {__MUSONIC_WEB_VERSION__}</span>
          </div>
          <LinkRow href="https://musonic.doodz.dev/" label={t.projectSite} />
          <LinkRow href="https://doodz.dev" label={t.creatorSite} />
        </div>
        <span className="menu-note">Musonic · made by Doodz</span>
      </div>
    </div>
  );
}

export function ProfileMenu() {
  const { session, logout, accounts, switchAccount, addAccount, client } = useApp();
  const navigate = useNavigate();
  const { account, available: statsAvailable } = useAccountRecaps();
  // Phone: a smaller avatar, top right.
  const phone = useIsPhone();
  const { avatar, editable } = useAccountAvatar(session);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState(false);
  const [about, setAbout] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  function toggle() {
    const box = buttonRef.current?.getBoundingClientRect();
    if (box) setPos({ left: Math.max(8, Math.min(box.left, window.innerWidth - MENU_WIDTH - 8)), top: box.bottom + 8 });
    setOpen(!open);
  }

  // The account's avatar, as its server keeps it.
  useEffect(() => {
    void refreshAvatar(session);
  }, [session]);

  // Whether this server offers statistics, and the recaps ready.
  useEffect(() => {
    if (open) void refreshRecaps(client, account);
  }, [open, client, account]);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="profile" ref={rootRef}>
      <button
        type="button"
        className="avatar-btn"
        ref={buttonRef}
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t.open}
        title={session.username}>
        <AccountAvatar name={session.username} size={phone ? 36 : 48} avatar={avatar} />
      </button>

      {open && (
        <div className="profile-menu" role="menu" aria-label={t.title} style={{ ...pos, width: MENU_WIDTH }}>
          <div className="profile-head">
            {editable ? (
              <button
                type="button"
                className="avatar-edit"
                aria-label={tr.avatar.edit}
                title={tr.avatar.edit}
                onClick={() => {
                  setOpen(false);
                  setEditing(true);
                }}>
                <AccountAvatar name={session.username} size={56} avatar={avatar} />
                <span className="avatar-edit-badge" aria-hidden="true">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
                  </svg>
                </span>
              </button>
            ) : (
              <AccountAvatar name={session.username} size={56} avatar={avatar} />
            )}
            <span className="profile-name">{session.username}</span>
            <span className="profile-server">{serverName(session.baseUrl)}</span>
          </div>

          <div className="menu-group">
            <span className="menu-group-title">{t.accounts}</span>
            {accounts.map((a) => (
              <button
                key={`${a.baseUrl}|${a.username}`}
                type="button"
                className="menu-row account-row"
                role="menuitem"
                aria-label={t.switchTo(a.username, serverName(a.baseUrl))}
                onClick={() => {
                  setOpen(false);
                  switchAccount(a);
                }}>
                <AccountAvatar name={a.username} size={28} avatar={a.baseUrl === session.baseUrl && a.username === session.username ? avatar : null} />
                <span className="account-text">
                  <span>{a.username}</span>
                  <span className="profile-server">{serverName(a.baseUrl)}</span>
                </span>
              </button>
            ))}
            <button
              type="button"
              className="menu-row"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                addAccount();
              }}>
              <span>{t.addAccount}</span>
              <Chevron />
            </button>
          </div>

          <div className="menu-group">
            {statsAvailable && (
              <button
                type="button"
                className="menu-row"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  navigate('/stats');
                }}>
                <span>{tr.stats.title}</span>
                <Chevron />
              </button>
            )}
            <button
              type="button"
              className="menu-row"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                setSettings(true);
              }}>
              <span>{t.settings}</span>
              <Chevron />
            </button>
            <button
              type="button"
              className="menu-row"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                setAbout(true);
              }}>
              <span>{t.about}</span>
              <Chevron />
            </button>
          </div>

          <div className="menu-group">
            <button
              type="button"
              className="menu-row is-destructive"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                setLeaving(true);
              }}>
              {t.logout}
            </button>
          </div>
        </div>
      )}
      {settings && <SettingsDialog onClose={() => setSettings(false)} />}
      {/* Out of the top bar: it fades out on scroll and sits below the phone's tab bar. */}
      {editing && createPortal(<AvatarDialog avatar={avatar} onClose={() => setEditing(false)} />, document.body)}
      {about && createPortal(<AboutDialog onClose={() => setAbout(false)} />, document.body)}
      {leaving && createPortal(
        <ConfirmDialog title={t.logoutTitle} confirm={t.logout} warning onConfirm={() => {
            // Another account may take over: this dialog must not stay open on it.
            setLeaving(false);
            logout();
          }} onClose={() => setLeaving(false)}>
          {t.logoutMessage(session.username, serverName(session.baseUrl))}
        </ConfirmDialog>,
        document.body,
      )}
    </div>
  );
}

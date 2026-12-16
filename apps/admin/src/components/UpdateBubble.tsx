/**
 * @file UpdateBubble.tsx
 * @description The console's update bubble, like a macOS notification (and like the app's and
 *   the web's): it slides in at the top right with a spring. A newer Musonic Server: its version,
 *   the Docker command that updates it (a container cannot replace itself), its release notes. A
 *   newer Musonic Web hosted by this server: "Install", done by the server. "Later" hides a
 *   version for a day.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import { useEffect, useState } from 'react';
import { Icon } from '@musonic/icons';
import type { WebApp } from '@musonic/core';
import { api } from '../api.ts';
import { t } from '../i18n/index.ts';
import { useStatus } from '../useStatus.ts';

const SNOOZE_MS = 24 * 3600 * 1000;
const LEAVE_MS = 260;
const UPDATE_COMMAND = 'docker compose pull && docker compose up -d';

type Notice =
  | { kind: 'server'; version: string; installed: string; url?: string }
  | { kind: 'web'; version: string; installed: string };

const snoozeKey = (n: Notice) => `musonic.console.update.${n.kind}`;

function snoozed(n: Notice): boolean {
  try {
    const s = JSON.parse(localStorage.getItem(snoozeKey(n)) ?? 'null') as { version: string; at: number } | null;
    return !!s && s.version === n.version && Date.now() - s.at < SNOOZE_MS;
  } catch {
    return false;
  }
}

/** "Later": this version is not offered again for a day. */
function snooze(n: Notice): void {
  localStorage.setItem(snoozeKey(n), JSON.stringify({ version: n.version, at: Date.now() }));
}

export function UpdateBubble() {
  const status = useStatus();
  const [web, setWeb] = useState<WebApp | null>(null);
  const [closed, setClosed] = useState<string[]>([]);
  const [leaving, setLeaving] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installed, setInstalled] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);

  // The hosted web client, once: its check asks GitHub.
  useEffect(() => {
    api<WebApp>('/v1/admin/webapp').then(setWeb).catch(() => {});
  }, []);

  const server = status?.releases.server;
  const notices: Notice[] = [];
  if (status?.serverUpdate && server) {
    notices.push({ kind: 'server', version: server.version, installed: status.version, url: server.url });
  }
  if (web?.installed && web.latest && web.installed !== web.latest) {
    notices.push({ kind: 'web', version: web.latest, installed: web.installed });
  }
  const notice = notices.find((n) => !closed.includes(n.kind) && !snoozed(n));

  const close = (later: boolean) => {
    if (!notice) return;
    if (later) snooze(notice);
    setLeaving(true);
    setTimeout(() => {
      setClosed((c) => [...c, notice.kind]);
      setLeaving(false);
      setInstalled(null);
      setError(false);
    }, LEAVE_MS);
  };

  const install = () => {
    setInstalling(true);
    setError(false);
    api<WebApp>('/v1/admin/webapp/install', { method: 'POST' })
      .then((w) => {
        setInstalled(w.installed ?? null);
        setTimeout(() => close(false), 2500);
      })
      .catch(() => setError(true))
      .finally(() => setInstalling(false));
  };

  const copy = () => {
    void navigator.clipboard?.writeText(UPDATE_COMMAND).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  if (!notice) return null;
  const u = t.updates;
  let title: string;
  let body: string;
  if (notice.kind === 'server') {
    title = u.serverTitle(notice.version);
    body = u.serverBody(notice.installed);
  } else if (installed) {
    title = u.webInstalled(installed);
    body = u.webInstalledBody;
  } else {
    title = u.webTitle(notice.version);
    body = error ? u.webFailed : u.webBody(notice.installed);
  }

  return (
    <div className={'update-bubble' + (leaving ? ' is-leaving' : '')} role="status" aria-live="polite">
      <div className="update-bubble-row">
        <span className="update-bubble-logo" aria-hidden="true">
          <Icon name="logo" size={40} />
        </span>
        <div className="update-bubble-texts">
          <span className="update-bubble-app">MUSONIC SERVER</span>
          <strong className="update-bubble-title">{title}</strong>
          <span className="update-bubble-body">{body}</span>
        </div>
      </div>
      {notice.kind === 'server' && (
        <button type="button" className="update-bubble-command" onClick={copy} title={u.copy}>
          <code>{UPDATE_COMMAND}</code>
          <span>{copied ? u.copied : u.copy}</span>
        </button>
      )}
      {!installed && (
        <div className="update-bubble-actions">
          <button type="button" className="update-bubble-btn" onClick={() => close(true)}>
            {u.later}
          </button>
          {notice.kind === 'server' ? (
            <a className="update-bubble-btn is-primary" href={notice.url} target="_blank" rel="noreferrer">
              {u.notes}
            </a>
          ) : (
            <button type="button" className="update-bubble-btn is-primary" onClick={install} disabled={installing}>
              {installing ? u.installing : error ? u.retry : u.install}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

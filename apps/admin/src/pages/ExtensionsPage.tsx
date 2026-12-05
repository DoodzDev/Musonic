/**
 * @file ExtensionsPage.tsx
 * @description « Extensions »: the audio extensions the server calls over HTTP (ADR-030).
 *   Added by their address (the server reads their manifest and gives a token, shown once),
 *   switched on and off, ordered, given a new token, read again, removed. Each card shows the
 *   live state the server reads from the extension and its response times. Every change applies
 *   at once, without a restart.
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

import { useCallback, useEffect, useState } from 'react';
import { Icon } from '@musonic/icons';
import type { ExtensionInfo, ExtensionToken } from '@musonic/core';
import { api, ApiError } from '../api.ts';
import { useAutoRefresh } from '../refresh.ts';
import { t } from '../i18n/index.ts';
import { CopyLink, ErrorLine, Modal, Toggle } from '../components/ui.tsx';

function stateTag(e: ExtensionInfo): [string, string] {
  const s = t.extensions.states;
  switch (e.state) {
    case 'ok':
      return ['ok', s.ok];
    case 'degraded':
      return ['wait', s.degraded];
    case 'credentials_expired':
      return ['bad', s.credentials_expired];
    case 'token_refused':
      return ['bad', s.token_refused];
    case 'disabled':
      return ['', s.disabled];
    default:
      return ['bad', s.unreachable];
  }
}

function AddModal({ onClose, onAdded }: { onClose: () => void; onAdded: (token: ExtensionToken) => void }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const x = t.extensions;
  const add = () => {
    setBusy(true);
    setError(null);
    api<ExtensionToken>('/v1/admin/extensions', { method: 'POST', body: { url: url.trim() } })
      .then(onAdded)
      .catch((e: ApiError) => setError(e.status === 409 ? x.already : e.status === 422 ? x.noManifest(e.message) : e.message))
      .finally(() => setBusy(false));
  };
  return (
    <Modal title={x.addTitle} onClose={onClose}>
      <p className="muted small">{x.addHelp}</p>
      <div className="field">
        <label>{x.address}</label>
        <input className="input" inputMode="url" autoComplete="off" spellCheck={false} placeholder="http://my-extension:8090" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && url.trim() && !busy && add()} autoFocus />
      </div>
      <p className="note">{x.addNote}</p>
      <ErrorLine error={error} />
      <div className="actions">
        <button className="btn ghost" onClick={onClose}>{t.common.cancel}</button>
        <button className="btn primary" disabled={!url.trim() || busy} onClick={add}>{busy ? x.reading : x.add}</button>
      </div>
    </Modal>
  );
}

function TokenModal({ token, onClose }: { token: ExtensionToken; onClose: () => void }) {
  const x = t.extensions;
  return (
    <Modal title={x.tokenTitle(token.name)} onClose={onClose}>
      <p className="muted small">{x.tokenHelp}</p>
      <CopyLink url={token.token} />
      <p className="note mt-s">{x.tokenOnce}</p>
      <div className="actions">
        <button className="btn primary" onClick={onClose}>{x.tokenDone}</button>
      </div>
    </Modal>
  );
}

function RemoveModal({ e, onClose, onRemove }: { e: ExtensionInfo; onClose: () => void; onRemove: () => void }) {
  const x = t.extensions;
  return (
    <Modal title={x.removeTitle(e.name)} onClose={onClose}>
      <p className="muted small">{x.removeHelp}</p>
      <div className="actions">
        <button className="btn ghost" onClick={onClose}>{t.common.cancel}</button>
        <button className="btn danger" onClick={onRemove}>{x.remove}</button>
      </div>
    </Modal>
  );
}

export function ExtensionsPage() {
  const [list, setList] = useState<ExtensionInfo[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [token, setToken] = useState<ExtensionToken | null>(null);
  const [removing, setRemoving] = useState<ExtensionInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const x = t.extensions;

  const load = useCallback(() => {
    api<ExtensionInfo[]>('/v1/admin/extensions')
      .then((l) => {
        setList(l);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);
  useAutoRefresh(load);

  const act = (p: Promise<unknown>) => {
    setError(null);
    p.then(load).catch((e: Error) => setError(e.message));
  };
  const path = (e: ExtensionInfo) => `/v1/admin/extensions/${encodeURIComponent(e.id)}`;
  const move = (i: number, by: number) => {
    if (!list) return;
    const ids = list.map((e) => e.id);
    const [moved] = ids.splice(i, 1);
    ids.splice(i + by, 0, moved);
    act(api('/v1/admin/extensions/order', { method: 'PUT', body: { ids } }));
  };

  return (
    <>
      <div className="head">
        <div><h1>{x.title}</h1><p className="sub">{x.sub}</p></div>
        <button className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" size={16} /> {x.add}</button>
      </div>
      <ErrorLine error={error} />

      {list && list.length === 0 && (
        <div className="card">
          <p className="muted">{x.empty}</p>
          <p className="small"><a href={x.docsUrl} target="_blank" rel="noreferrer">{x.howTo}</a></p>
        </div>
      )}

      {list && list.length > 0 && (
        <>
          <p className="muted small">{x.order}</p>
          {list.map((e, i) => {
            const [kind, label] = stateTag(e);
            const details = [e.author, e.license, e.imports ? x.imports : x.noImports].filter(Boolean).join(' · ');
            return (
              <div key={e.id} className="card mt-s">
                <div className="spread">
                  <div style={{ minWidth: 0 }}>
                    <h2 style={{ marginBottom: 2 }}>{i + 1}. {e.name} <span className="muted small">{e.version}</span></h2>
                    {e.description && <p className="small">{e.description}</p>}
                    <p className="muted small" style={{ wordBreak: 'break-all' }}>{e.url} · {e.id}</p>
                    {details && <p className="muted small">{details}</p>}
                  </div>
                  <Toggle label={x.enabled} on={e.enabled} onChange={(on) => act(api(path(e), { method: 'PATCH', body: { enabled: on } }))} />
                </div>
                <div className="list-item mt-s">
                  <div className="small">
                    <span className={`tag ${kind}`}>{label}</span>
                    {e.message && <span className="muted"> {e.message}</span>}
                    {e.state === 'token_refused' && <div className="muted">{x.tokenRefusedHelp}</div>}
                    {e.alert && <div className="tag bad mt-s" title={e.alert}>{x.lastProblem(e.alert.length > 90 ? `${e.alert.slice(0, 90)}…` : e.alert)}</div>}
                    <div className="muted">{e.resolves > 0 && e.latencyP50Ms !== null && e.latencyP95Ms !== null ? x.latency(e.latencyP50Ms, e.latencyP95Ms, e.resolves) : x.noLatency}</div>
                  </div>
                </div>
                <div className="row mt-s" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <button className="btn sm" disabled={i === 0} aria-label={x.up} title={x.up} onClick={() => move(i, -1)}>↑</button>
                  <button className="btn sm" disabled={i === list.length - 1} aria-label={x.down} title={x.down} onClick={() => move(i, 1)}>↓</button>
                  <button className="btn sm" onClick={() => act(api(`${path(e)}/refresh`, { method: 'POST' }))}><Icon name="refresh" size={14} /> {x.refresh}</button>
                  <button className="btn sm" onClick={() => api<ExtensionToken>(`${path(e)}/token`, { method: 'POST' }).then((tk) => { setToken(tk); load(); }).catch((err: Error) => setError(err.message))}>{x.newToken}</button>
                  {e.homepage && <a className="btn sm ghost" href={e.homepage} target="_blank" rel="noreferrer">{x.homepage}</a>}
                  <button className="btn sm danger" style={{ marginLeft: 'auto' }} onClick={() => setRemoving(e)}><Icon name="trash" size={14} /> {x.remove}</button>
                </div>
              </div>
            );
          })}
          <p className="note mt">{x.responsibility} <a href={x.docsUrl} target="_blank" rel="noreferrer">{x.howTo}</a></p>
        </>
      )}

      {adding && <AddModal onClose={() => setAdding(false)} onAdded={(tk) => { setAdding(false); setToken(tk); load(); }} />}
      {token && <TokenModal token={token} onClose={() => setToken(null)} />}
      {removing && <RemoveModal e={removing} onClose={() => setRemoving(null)} onRemove={() => { const e = removing; setRemoving(null); act(api(path(e), { method: 'DELETE' })); }} />}
    </>
  );
}

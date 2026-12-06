/**
 * @file ExtensionsPage.tsx
 * @description « Extensions » (ADR-030, ADR-032). Two kinds in one list:
 *   - a `.musonic` file the server runs itself, in a sandbox: dropped on the page (or chosen,
 *     or given by its https address), shown with what it asks for before it is installed,
 *     updated by dropping a new version, put back to the version before;
 *   - a program running next to the server, added by its address (token shown once, or none
 *     when it registers itself).
 *   Each card: live state, response times, order, Settings page (drawn from the manifest, the
 *   values checked by the extension), removal. Every change applies at once, without a restart.
 * @author DoodzProg
 * @version 0.2.0
 * @license CC-BY-NC-4.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@musonic/icons';
import type { ExtensionInfo, ExtensionToken, PackagePreview, SettingError, SettingInfo } from '@musonic/core';
import { api, apiBytes, ApiError } from '../api.ts';
import { useAutoRefresh } from '../refresh.ts';
import { lang, t } from '../i18n/index.ts';
import { CopyLink, ErrorLine, Modal, Toggle } from '../components/ui.tsx';

const BASE = '/v1/admin/extensions';
const path = (id: string) => `${BASE}/${encodeURIComponent(id)}`;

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

/** Where a `.musonic` comes from: a file of this computer, or an https address. */
type Source = { file: File } | { url: string };

function isPackageUrl(url: string) {
  return /^https:\/\/\S+\.musonic(?:[?#]\S*)?$/i.test(url.trim());
}

/** The message of a refused `.musonic` file, in the console's language when it is known. */
function packageError(e: Error): string {
  const x = t.extensions;
  if (e instanceof ApiError && e.status === 409 && e.message.includes('already added by address')) return x.byAddressFirst;
  return e.message;
}

function readPackage(source: Source, install: boolean): Promise<PackagePreview> {
  if ('file' in source) return apiBytes<PackagePreview>(`${BASE}/package?install=${install}`, source.file);
  return api<PackagePreview>(`${BASE}/package-url`, { method: 'POST', body: { url: source.url, install } });
}

function Disclaimer() {
  return <p className="note mt-s">{t.extensions.disclaimer}</p>;
}

function Network({ domains }: { domains: string[] }) {
  const x = t.extensions;
  if (domains.length === 0) return <p className="muted small">{x.noNetwork}</p>;
  return (
    <div className="small">
      <span className="muted">{x.network}</span>
      <div className="perm">{domains.map((d) => <code key={d}>{d}</code>)}</div>
    </div>
  );
}

/** A drop zone that also opens the file chooser. */
function DropZone({ onFile }: { onFile: (f: File) => void }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const x = t.extensions;
  return (
    <div
      className={'drop' + (over ? ' over' : '')}
      role="button"
      tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f) onFile(f);
      }}
    >
      <Icon name="plus" size={18} />
      <div><strong>{x.dropTitle}</strong></div>
      <div className="muted small">{x.dropHelp}</div>
      <input ref={input} type="file" accept=".musonic" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
    </div>
  );
}

function AddModal({ onClose, onPackage, onAdded }: { onClose: () => void; onPackage: (s: Source) => void; onAdded: (token: ExtensionToken) => void }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const x = t.extensions;
  const add = () => {
    const address = url.trim();
    if (isPackageUrl(address)) {
      onPackage({ url: address });
      return;
    }
    setBusy(true);
    setError(null);
    api<ExtensionToken>(BASE, { method: 'POST', body: { url: address } })
      .then(onAdded)
      .catch((e: ApiError) => setError(e.status === 409 ? x.already : e.status === 422 ? x.noManifest(e.message) : e.message))
      .finally(() => setBusy(false));
  };
  return (
    <Modal title={x.addTitle} onClose={onClose}>
      <DropZone onFile={(file) => onPackage({ file })} />
      <div className="or">{x.or}</div>
      <div className="field">
        <label>{x.address}</label>
        <input className="input" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://…/extension.musonic" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && url.trim() && !busy && add()} />
        <span className="muted small">{x.addressHelp}</span>
      </div>
      <Disclaimer />
      <ErrorLine error={error} />
      <div className="actions">
        <button className="btn ghost" onClick={onClose}>{t.common.cancel}</button>
        <button className="btn primary" disabled={!url.trim() || busy} onClick={add}>{busy ? x.reading : x.add}</button>
      </div>
    </Modal>
  );
}

/** What a `.musonic` is and asks for; installed on confirmation. */
function PreviewModal({ source, onClose, onInstalled }: { source: Source; onClose: () => void; onInstalled: (p: PackagePreview) => void }) {
  const [preview, setPreview] = useState<PackagePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setError] = useState<string | null>(null);
  const x = t.extensions;
  const wrongFile = 'file' in source && !source.file.name.toLowerCase().endsWith('.musonic');
  const error = wrongFile ? x.notMusonic : failed;
  useEffect(() => {
    if (wrongFile) return;
    readPackage(source, false).then(setPreview).catch((e: Error) => setError(packageError(e)));
  }, [source, wrongFile]);
  const install = () => {
    setBusy(true);
    setError(null);
    readPackage(source, true)
      .then(onInstalled)
      .catch((e: Error) => setError(packageError(e)))
      .finally(() => setBusy(false));
  };
  const p = preview;
  const title = p ? (p.installedVersion ? x.updateTitle(p.name) : x.previewTitle(p.name)) : x.checking;
  const does = p ? p.capabilities.map((c) => x.capability[c]).filter(Boolean).join(' · ') : '';
  return (
    <Modal title={title} onClose={onClose}>
      {!p && !error && <p className="muted small">{x.checking}</p>}
      {p && (
        <>
          <p className="small">
            <strong>{p.name}</strong> <span className="muted">{p.version}{p.author ? ` · ${x.by(p.author)}` : ''}{p.license ? ` · ${p.license}` : ''}</span>
          </p>
          {p.description && <p className="small">{p.description}</p>}
          <p className="muted small" style={{ wordBreak: 'break-all' }}>{p.id}{p.homepage && <> · <a href={p.homepage} target="_blank" rel="noreferrer">{x.homepage}</a></>}</p>
          {p.installedVersion && <p className="note mt-s">{x.updateFrom(p.installedVersion, p.version)}</p>}
          {does && <p className="small mt-s"><span className="muted">{x.does}</span> {does}</p>}
          {p.playlistPatterns.length > 0 && <p className="muted small">{x.readsPlaylists(p.playlistPatterns.join(', '))}</p>}
          <div className="mt-s"><Network domains={p.network} /></div>
          <Disclaimer />
        </>
      )}
      <ErrorLine error={error} />
      <div className="actions">
        <button className="btn ghost" onClick={onClose}>{t.common.cancel}</button>
        {p && <button className="btn primary" disabled={busy} onClick={install}>{busy ? x.installing : p.installedVersion ? x.update : x.install}</button>}
      </div>
    </Modal>
  );
}

/** The Settings page of an extension, drawn from its manifest. */
function SettingsModal({ e, onClose, onSaved }: { e: ExtensionInfo; onClose: () => void; onSaved: () => void }) {
  const [fields, setFields] = useState<SettingInfo[] | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<SettingError[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const x = t.extensions;
  useEffect(() => {
    api<{ fields: SettingInfo[] }>(`${path(e.id)}/settings?lang=${lang}`)
      .then((r) => {
        setFields(r.fields);
        // Secrets start empty: typed only to replace them.
        setValues(Object.fromEntries(r.fields.filter((f) => f.type !== 'secret').map((f) => [f.key, f.value ?? ''])));
      })
      .catch((err: Error) => setError(err.message));
  }, [e.id]);
  const set = (key: string, value: string) => setValues((v) => ({ ...v, [key]: value }));
  const save = () => {
    setBusy(true);
    setError(null);
    setErrors([]);
    api<{ ok: boolean; errors: SettingError[] }>(`${path(e.id)}/settings`, { method: 'PUT', body: { values } })
      .then((r) => {
        if (r.ok) onSaved();
        else setErrors(r.errors);
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setBusy(false));
  };
  const errorOf = (key: string) => errors.find((er) => er.key === key)?.message;
  const general = errors.filter((er) => !fields?.some((f) => f.key === er.key)).map((er) => er.message).join(' ');
  return (
    <Modal title={x.settingsTitle(e.name)} onClose={onClose}>
      <p className="muted small">{x.settingsHelp}</p>
      {fields && fields.length === 0 && <p className="muted">{x.noSettings}</p>}
      {fields?.map((f) => (
        <div className="field" key={f.key}>
          <label htmlFor={`s-${f.key}`}>{f.label}{f.required ? ' *' : ''}</label>
          {f.type === 'boolean' ? (
            <Toggle label={f.label} on={values[f.key] === 'true'} onChange={(on) => set(f.key, on ? 'true' : 'false')} />
          ) : f.type === 'select' ? (
            <select id={`s-${f.key}`} className="input" value={values[f.key] ?? ''} onChange={(ev) => set(f.key, ev.target.value)}>
              {!f.required && <option value="">{x.choose}</option>}
              {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          ) : (
            <input
              id={`s-${f.key}`}
              className="input"
              type={f.type === 'secret' ? 'password' : f.type === 'number' ? 'number' : f.type === 'url' ? 'url' : 'text'}
              autoComplete={f.type === 'secret' ? 'new-password' : 'off'}
              spellCheck={false}
              placeholder={f.type === 'secret' && f.set ? x.secretSet : ''}
              value={values[f.key] ?? ''}
              onChange={(ev) => set(f.key, ev.target.value)}
            />
          )}
          {f.help && <span className="muted small">{f.help}</span>}
          {errorOf(f.key) && <span className="field-error">{errorOf(f.key)}</span>}
        </div>
      ))}
      <ErrorLine error={error ?? (general || null)} />
      <div className="actions">
        <button className="btn ghost" onClick={onClose}>{t.common.cancel}</button>
        <button className="btn primary" disabled={!fields || busy} onClick={save}>{busy ? x.saving : x.save}</button>
      </div>
    </Modal>
  );
}

function TokenModal({ token, onClose }: { token: ExtensionToken; onClose: () => void }) {
  const x = t.extensions;
  return (
    <Modal title={x.tokenTitle(token.name)} onClose={onClose}>
      {token.registered ? (
        <p className="small">{x.registered(token.name)}</p>
      ) : (
        <>
          <p className="muted small">{x.tokenHelp}</p>
          <CopyLink url={token.token} />
          <p className="note mt-s">{x.tokenOnce}</p>
        </>
      )}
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
  const [source, setSource] = useState<Source | null>(null);
  const [settingsOf, setSettingsOf] = useState<ExtensionInfo | null>(null);
  const [token, setToken] = useState<ExtensionToken | null>(null);
  const [removing, setRemoving] = useState<ExtensionInfo | null>(null);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const update = useRef<HTMLInputElement>(null);
  const x = t.extensions;

  const load = useCallback(() => {
    api<ExtensionInfo[]>(BASE)
      .then((l) => {
        setList(l);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);
  useAutoRefresh(load);

  // A .musonic file dropped anywhere on the page.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const enter = (e: DragEvent) => { if (hasFiles(e)) { depth++; setDragging(true); } };
    const leave = (e: DragEvent) => { if (hasFiles(e) && --depth <= 0) { depth = 0; setDragging(false); } };
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    // Seen before any part of the page (capture): the banner goes even when the drop zone of a
    // card takes the file and stops it there.
    const reset = () => { depth = 0; setDragging(false); };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const f = e.dataTransfer?.files[0];
      if (f) { setAdding(false); setSource({ file: f }); }
    };
    addEventListener('dragenter', enter);
    addEventListener('dragleave', leave);
    addEventListener('dragover', over);
    addEventListener('drop', drop);
    addEventListener('drop', reset, true);
    addEventListener('dragend', reset, true);
    return () => {
      removeEventListener('dragenter', enter);
      removeEventListener('dragleave', leave);
      removeEventListener('dragover', over);
      removeEventListener('drop', drop);
      removeEventListener('drop', reset, true);
      removeEventListener('dragend', reset, true);
    };
  }, []);

  const act = (p: Promise<unknown>) => {
    setError(null);
    setNotice(null);
    p.then(load).catch((e: Error) => setError(e.message));
  };
  const move = (i: number, by: number) => {
    if (!list) return;
    const ids = list.map((e) => e.id);
    const [moved] = ids.splice(i, 1);
    ids.splice(i + by, 0, moved);
    act(api(`${BASE}/order`, { method: 'PUT', body: { ids } }));
  };
  const installed = (p: PackagePreview) => {
    setSource(null);
    api<ExtensionInfo[]>(BASE)
      .then((l) => {
        setList(l);
        // A new extension with settings: its page opens at once.
        const e = l.find((it) => it.id === p.id);
        if (e && e.hasSettings && e.settingsMissing) setSettingsOf(e);
      })
      .catch((e: Error) => setError(e.message));
  };

  return (
    <>
      <div className="head">
        <div><h1>{x.title}</h1><p className="sub">{x.sub}</p></div>
        <button className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" size={16} /> {x.add}</button>
      </div>
      <ErrorLine error={error} />
      {notice && <p className="note">{notice}</p>}

      {list && list.length === 0 && (
        <div className="card">
          <p className="muted">{x.empty}</p>
          <div className="mt-s"><DropZone onFile={(file) => setSource({ file })} /></div>
          <Disclaimer />
          <p className="small mt-s"><a href={x.docsUrl} target="_blank" rel="noreferrer">{x.howTo}</a></p>
        </div>
      )}

      {list && list.length > 0 && (
        <>
          <p className="muted small">{x.order}</p>
          {list.map((e, i) => {
            const [kind, label] = stateTag(e);
            const wasm = e.kind === 'wasm';
            const details = [e.author, e.license, e.imports ? x.imports : x.noImports].filter(Boolean).join(' · ');
            const origin = wasm && e.url === 'file' ? null : e.url;
            return (
              <div key={e.id} className="card mt-s">
                <div className="spread">
                  <div style={{ minWidth: 0 }}>
                    <h2 style={{ marginBottom: 2 }}>{i + 1}. {e.name} <span className="muted small">{e.version}</span></h2>
                    {e.description && <p className="small">{e.description}</p>}
                    <p className="muted small" style={{ wordBreak: 'break-all' }}><span className="tag">{wasm ? x.fileKind : x.addressKind}</span>{origin ? ` · ${origin}` : ''} · {e.id}</p>
                    {details && <p className="muted small">{details}</p>}
                    {wasm && <div className="mt-s"><Network domains={e.network} /></div>}
                    {e.playlistPatterns.length > 0 && <p className="muted small">{x.readsPlaylists(e.playlistPatterns.join(', '))}</p>}
                  </div>
                  <Toggle label={x.enabled} on={e.enabled} onChange={(on) => act(api(path(e.id), { method: 'PATCH', body: { enabled: on } }))} />
                </div>
                <div className="list-item mt-s">
                  <div className="small">
                    <span className={`tag ${kind}`}>{label}</span>
                    {e.settingsMissing && <> <span className="tag wait">{x.settingsMissing}</span></>}
                    {e.message && <span className="muted"> {e.message}</span>}
                    {e.state === 'token_refused' && <div className="muted">{x.tokenRefusedHelp}</div>}
                    {e.alert && <div className="tag bad mt-s" title={e.alert}>{x.lastProblem(e.alert.length > 90 ? `${e.alert.slice(0, 90)}…` : e.alert)}</div>}
                    <div className="muted">{e.resolves > 0 && e.latencyP50Ms !== null && e.latencyP95Ms !== null ? x.latency(e.latencyP50Ms, e.latencyP95Ms, e.resolves) : x.noLatency}</div>
                    {e.memoryBytes !== null && e.memoryBytes > 0 && <div className="muted">{x.memory(Math.max(1, Math.round(e.memoryBytes / 1048576)))}</div>}
                  </div>
                </div>
                <div className="row mt-s" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <button className="btn sm" disabled={i === 0} aria-label={x.up} title={x.up} onClick={() => move(i, -1)}>↑</button>
                  <button className="btn sm" disabled={i === list.length - 1} aria-label={x.down} title={x.down} onClick={() => move(i, 1)}>↓</button>
                  {e.hasSettings && <button className={'btn sm' + (e.settingsMissing ? ' primary' : '')} onClick={() => setSettingsOf(e)}>{x.settings}</button>}
                  {wasm ? (
                    <>
                      <button className="btn sm" onClick={() => update.current?.click()}>{x.newVersion}</button>
                      {e.url.startsWith('https://') && <button className="btn sm" onClick={() => act(api(`${path(e.id)}/refresh`, { method: 'POST' }))}><Icon name="refresh" size={14} /> {x.downloadAgain}</button>}
                      {e.previousVersion && <button className="btn sm" onClick={() => act(api(`${path(e.id)}/rollback`, { method: 'POST' }))}>{x.rollback(e.previousVersion)}</button>}
                    </>
                  ) : (
                    <>
                      <button className="btn sm" onClick={() => act(api(`${path(e.id)}/refresh`, { method: 'POST' }))}><Icon name="refresh" size={14} /> {x.refresh}</button>
                      <button className="btn sm" onClick={() => api<ExtensionToken>(`${path(e.id)}/token`, { method: 'POST' }).then((tk) => { setToken(tk); load(); }).catch((err: Error) => setError(err.message))}>{x.newToken}</button>
                    </>
                  )}
                  {e.homepage && <a className="btn sm ghost" href={e.homepage} target="_blank" rel="noreferrer">{x.homepage}</a>}
                  <button className="btn sm danger" style={{ marginLeft: 'auto' }} onClick={() => setRemoving(e)}><Icon name="trash" size={14} /> {x.remove}</button>
                </div>
              </div>
            );
          })}
          <p className="note mt">{x.disclaimer} {x.responsibility} <a href={x.docsUrl} target="_blank" rel="noreferrer">{x.howTo}</a></p>
        </>
      )}

      <input ref={update} type="file" accept=".musonic" hidden onChange={(ev) => { const f = ev.target.files?.[0]; if (f) setSource({ file: f }); ev.target.value = ''; }} />
      {dragging && <div className="page-drop"><div>{x.dropPage}</div></div>}
      {adding && <AddModal onClose={() => setAdding(false)} onPackage={(s) => { setAdding(false); setSource(s); }} onAdded={(tk) => { setAdding(false); setToken(tk); load(); }} />}
      {source && <PreviewModal source={source} onClose={() => setSource(null)} onInstalled={installed} />}
      {settingsOf && <SettingsModal e={settingsOf} onClose={() => setSettingsOf(null)} onSaved={() => { setSettingsOf(null); setNotice(x.saved); load(); }} />}
      {token && <TokenModal token={token} onClose={() => setToken(null)} />}
      {removing && <RemoveModal e={removing} onClose={() => setRemoving(null)} onRemove={() => { const e = removing; setRemoving(null); act(api(path(e.id), { method: 'DELETE' })); }} />}
    </>
  );
}

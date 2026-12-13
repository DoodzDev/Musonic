/**
 * @file session.ts
 * @description Keeps the Subsonic session for the lifetime of the browser tab,
 *   or on this browser when the user ticked "Remember me". On Musonic Server the
 *   session holds a device key, elsewhere the Subsonic token (ADR-021).
 *   Several accounts, as in the app: each signed-in account is kept the same way
 *   (this tab only, or this browser when remembered), to switch between them.
 * @author DoodzProg
 * @version 0.5.0
 * @license CC-BY-NC-4.0
 */

import type { SubsonicSession } from '@musonic/core';

const SESSION_KEY = 'musonic.session';
const LAST_SERVER_KEY = 'musonic.lastServer';
/** Every signed-in account (the active one included), per storage. */
const ACCOUNTS_KEY = 'musonic.accounts';

// sessionStorage by default: the token or key is a reusable credential, so it is
// dropped when the tab closes. localStorage only when the user asked to be
// remembered (and was warned). The clear password is never stored.
export function loadSession(): SubsonicSession | null {
  try {
    const tab = sessionStorage.getItem(SESSION_KEY);
    const raw = tab ?? localStorage.getItem(SESSION_KEY);
    const session = raw ? parseSession(JSON.parse(raw)) : null;
    // Signed in before accounts were listed: it joins the list of its storage.
    const store = tab ? sessionStorage : localStorage;
    if (session && !readAccounts(store).some((s) => sameAccount(s, session))) {
      store.setItem(ACCOUNTS_KEY, JSON.stringify([...readAccounts(store), session]));
    }
    return session;
  } catch {
    return null;
  }
}

function parseSession(value: unknown): SubsonicSession | null {
  try {
    if (!value || typeof value !== 'object') return null;
    const s = value as Partial<SubsonicSession>;
    if (typeof s.baseUrl !== 'string' || typeof s.username !== 'string' || typeof s.token !== 'string' || typeof s.salt !== 'string') {
      return null;
    }
    const session: SubsonicSession = { baseUrl: s.baseUrl, username: s.username, token: s.token, salt: s.salt };
    if (typeof s.apiKey === 'string' && typeof s.apiKeyId === 'string') {
      session.apiKey = s.apiKey;
      session.apiKeyId = s.apiKeyId;
    }
    return session.apiKey || session.token ? session : null;
  } catch {
    return null;
  }
}

export function saveSession(session: SubsonicSession, remember: boolean): void {
  try {
    clearSession();
    (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(session));
    localStorage.setItem(LAST_SERVER_KEY, session.baseUrl);
    forgetAccount(session);
    const store = remember ? localStorage : sessionStorage;
    store.setItem(ACCOUNTS_KEY, JSON.stringify([...readAccounts(store), session]));
  } catch {
    // Storage can be unavailable (private mode): the session then lasts until reload.
  }
}

/** Same account: same server and user name. */
export function sameAccount(a: SubsonicSession, b: SubsonicSession): boolean {
  return a.baseUrl === b.baseUrl && a.username === b.username;
}

function readAccounts(store: Storage): SubsonicSession[] {
  try {
    const list: unknown = JSON.parse(store.getItem(ACCOUNTS_KEY) ?? '[]');
    return Array.isArray(list) ? list.map(parseSession).filter((s): s is SubsonicSession => s !== null) : [];
  } catch {
    return [];
  }
}

/** Every account signed in on this tab or remembered on this browser, with whether it is remembered. */
export function loadAccounts(): { session: SubsonicSession; remember: boolean }[] {
  const remembered = readAccounts(localStorage).map((session) => ({ session, remember: true }));
  const tab = readAccounts(sessionStorage)
    .filter((s) => !remembered.some((r) => sameAccount(r.session, s)))
    .map((session) => ({ session, remember: false }));
  return [...remembered, ...tab];
}

/** Drops an account from the list (log out, or refused by its server). */
export function forgetAccount(session: SubsonicSession): void {
  try {
    for (const store of [localStorage, sessionStorage]) {
      store.setItem(ACCOUNTS_KEY, JSON.stringify(readAccounts(store).filter((s) => !sameAccount(s, session))));
    }
  } catch {
    // Nothing to forget.
  }
}

export function clearSession(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** Last server address used on this browser, to prefill the login form. Not a secret. */
export function loadLastServer(): string {
  try {
    return localStorage.getItem(LAST_SERVER_KEY) ?? '';
  } catch {
    return '';
  }
}

/**
 * Address the browser actually calls. In development every request goes
 * through the Vite relay (see vite.config.ts), because some servers send no
 * CORS headers. In production the server address is used as is.
 */
export function transportBaseUrl(baseUrl: string): string {
  if (!import.meta.env.DEV) return baseUrl;
  try {
    const url = new URL(baseUrl);
    return `/__relay/${url.protocol.replace(':', '')}/${url.host}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return baseUrl;
  }
}

/** Session as seen by the API client: same credentials, transport address. */
export function transportSession(session: SubsonicSession): SubsonicSession {
  return { ...session, baseUrl: transportBaseUrl(session.baseUrl) };
}

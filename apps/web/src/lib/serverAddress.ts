/**
 * @file serverAddress.ts
 * @description The server address of the sign-in form: the server this page comes from, when it
 *   hosts the player; the missing `http://` or `https://`; and the addresses this page can
 *   never reach (a page in HTTPS may not call a server in HTTP), said before trying.
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */
import { isLocalAddress, isLocalHost } from '@musonic/core/address';

/** A server that does not answer is given up after this long, instead of "Signing in…" for ever. */
const SIGN_IN_TIMEOUT = 15_000;
const PROBE_TIMEOUT = 5_000;

/** The `fetch` of one sign-in: all its requests together fail when the server says nothing for too long. */
export function patientFetch(): typeof fetch {
  const signal = AbortSignal.timeout(SIGN_IN_TIMEOUT);
  return (input, init) => fetch(input, { ...init, signal });
}

/** The address of the server this page comes from, or null when no Musonic Server hosts it. */
export async function hostingServer(): Promise<string | null> {
  try {
    const res = await fetch(`${location.origin}/v1/info`, { signal: AbortSignal.timeout(PROBE_TIMEOUT) });
    const info = res.ok ? ((await res.json()) as { server?: string }) : null;
    return info?.server === 'musonic' ? location.origin : null;
  } catch {
    return null;
  }
}

/** Whether something answers at this address. Nothing about the account is sent. */
async function answers(address: string): Promise<boolean> {
  try {
    await fetch(address, { mode: 'no-cors', signal: AbortSignal.timeout(PROBE_TIMEOUT) });
    return true;
  } catch {
    return false;
  }
}

/** A page in HTTPS cannot call a server in HTTP, except on this very computer. */
function blockedHere(address: string): boolean {
  const { protocol, hostname } = new URL(address);
  return location.protocol === 'https:' && protocol === 'http:' && !/^(localhost|127\..+|\[::1\])$/.test(hostname);
}

export type ServerAddress =
  | { address: string }
  /** `player`: the web player that this server would host itself, reachable in HTTP. */
  | { problem: 'invalid' }
  | { problem: 'blocked'; player: string };

/**
 * The full address for what was typed. Without `http://` or `https://`: HTTPS, except on the
 * home network, where HTTP is tried when HTTPS does not answer (never elsewhere: the password
 * would travel in clear).
 */
export async function resolveAddress(typed: string): Promise<ServerAddress> {
  const text = typed.trim();
  const blocked = (address: string): ServerAddress => ({ problem: 'blocked', player: `${new URL(address).origin}/app/` });
  try {
    if (/^https?:\/\//i.test(text)) {
      new URL(text);
      return blockedHere(text) ? blocked(text) : { address: text };
    }
    const secure = `https://${text}`;
    const plain = `http://${text}`;
    if (!isLocalHost(new URL(secure).hostname.replace(/^\[|\]$/g, '')) || !isLocalAddress(plain)) return { address: secure };
    if (await answers(secure)) return { address: secure };
    return blockedHere(plain) ? blocked(plain) : { address: plain };
  } catch {
    return { problem: 'invalid' };
  }
}

/**
 * @file avatar.ts
 * @description The signed-in account's avatar (ADR-039): read from Musonic Server
 *   (`GET /v1/me`), changed with `PUT` / `DELETE /v1/me/avatar`, and followed live when
 *   another device of the account changes it (Musonic Connect events). Kept in this
 *   browser, so the avatar shows before the server answers. On a server without avatars
 *   (an older Musonic Server, Navidrome…) the initial on orange stays and it cannot be edited.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import type { Avatar, SubsonicSession } from '@musonic/core';
import { pref } from '../player/prefs.ts';
import { v1 } from './musonicApi.ts';
import { accountOf } from './recaps.ts';

type Known = { account: string | null; avatar: Avatar | null; editable: boolean };

const isKnown = (v: unknown): v is Known =>
  typeof v === 'object' && v !== null && typeof (v as Known).editable === 'boolean' && 'avatar' in v;

const known = pref<Known>('musonic.avatar.v1', { account: null, avatar: null, editable: false }, isKnown);

/** Asks the server for `session`'s avatar; unreachable: what is known stays. */
export async function refreshAvatar(session: SubsonicSession): Promise<void> {
  const account = accountOf(session);
  if (known.get().account !== account) known.set({ account, avatar: null, editable: false });
  try {
    const me = await v1<{ avatar?: Avatar | null }>(session, '/v1/me');
    known.set({ account, avatar: me.avatar ?? null, editable: 'avatar' in me });
  } catch {
    // Kept as it was.
  }
}

/** Another device of the account changed it (Musonic Connect event). */
export function avatarChanged(session: { baseUrl: string; username: string }, avatar: Avatar | null): void {
  known.set({ account: accountOf(session), avatar, editable: true });
}

/** Saves `avatar` for the account (`null`: back to the default); throws when the server refuses. */
export async function saveAvatar(session: SubsonicSession, avatar: Avatar | null): Promise<void> {
  const r = avatar
    ? await v1<{ avatar: Avatar | null }>(session, '/v1/me/avatar', { method: 'PUT', body: avatar })
    : await v1<{ avatar: Avatar | null }>(session, '/v1/me/avatar', { method: 'DELETE' });
  known.set({ account: accountOf(session), avatar: r.avatar, editable: true });
}

/** The account's avatar (null: the default), and whether its server lets it be changed. */
export function useAccountAvatar(session: { baseUrl: string; username: string }): { avatar: Avatar | null; editable: boolean } {
  const state = known.use();
  return state.account === accountOf(session) ? state : { avatar: null, editable: false };
}

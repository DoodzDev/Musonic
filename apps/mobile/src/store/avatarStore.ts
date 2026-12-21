/**
 * @file avatarStore.ts
 * @description The active account's avatar (ADR-039): read from Musonic Server
 *   (`GET /v1/me`), changed with `PUT` / `DELETE /v1/me/avatar`, and followed live when
 *   another device of the account changes it (Musonic Connect events). Kept on the
 *   phone, so the avatar shows before the server answers. On a server without avatars
 *   (an older Musonic Server, Navidrome…) the initial on orange stays and it cannot be edited.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import {create} from 'zustand';
import {persist, createJSONStorage} from 'zustand/middleware';
import type {Avatar} from '@musonic/core/avatar';
import {mmkvStorage} from './storage';
import {useSettingsStore, type Server} from './settingsStore';

type AvatarState = {
  /** The account `avatar` belongs to. */
  account: string | null;
  /** `null`: the default (the initial on orange). */
  avatar: Avatar | null;
  /** Whether the account's server keeps avatars. */
  editable: boolean;
  refresh: () => Promise<void>;
  /** Saves `avatar` (`null`: back to the default); throws when the server refuses. */
  save: (avatar: Avatar | null) => Promise<void>;
  /** Another device of the account changed it. */
  changed: (avatar: Avatar | null) => void;
};

function activeServer(): Server | null {
  const {servers, activeServerId} = useSettingsStore.getState();
  return servers.find(s => s.id === activeServerId) ?? null;
}

async function me<T>(server: Server, path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(`${server.url.replace(/\/+$/, '').replace(/\/rest$/, '')}${path}`, {
    method,
    headers: {Authorization: `Bearer ${server.apiKey}`, ...(body === undefined ? {} : {'Content-Type': 'application/json'})},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export const useAvatarStore = create<AvatarState>()(
  persist(
    (set, get) => ({
      account: null,
      avatar: null,
      editable: false,
      refresh: async () => {
        const server = activeServer();
        const account = server?.id ?? null;
        if (get().account !== account) set({account, avatar: null, editable: false});
        // Musonic Server only (device key).
        if (!server?.apiKey) return;
        try {
          const r = await me<{avatar?: Avatar | null}>(server, '/v1/me');
          if (activeServer()?.id !== account) return;
          set({account, avatar: r.avatar ?? null, editable: 'avatar' in r});
        } catch {
          // Unreachable: what is known stays.
        }
      },
      save: async avatar => {
        const server = activeServer();
        if (!server?.apiKey) throw new Error('no Musonic Server');
        const r = avatar
          ? await me<{avatar: Avatar | null}>(server, '/v1/me/avatar', 'PUT', avatar)
          : await me<{avatar: Avatar | null}>(server, '/v1/me/avatar', 'DELETE');
        set({account: server.id, avatar: r.avatar, editable: true});
      },
      changed: avatar => set({account: activeServer()?.id ?? null, avatar, editable: true}),
    }),
    {
      name: 'musonic-avatar',
      storage: createJSONStorage(() => mmkvStorage),
      version: 1,
      partialize: s => ({account: s.account, avatar: s.avatar, editable: s.editable}),
    },
  ),
);

/** The active account's avatar (null: the default), and whether it can be changed. */
export function useAccountAvatar(): {avatar: Avatar | null; editable: boolean} {
  const account = useSettingsStore(s => s.activeServerId);
  const owner = useAvatarStore(s => s.account);
  const avatar = useAvatarStore(s => s.avatar);
  const editable = useAvatarStore(s => s.editable);
  return owner === account ? {avatar, editable} : {avatar: null, editable: false};
}

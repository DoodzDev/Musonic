/**
 * @file playlistMembers.ts
 * @description Members of a shared playlist (ADR-034), on Musonic Server: read, invite an
 *   account by its name, remove one or leave.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import type {PlaylistMembers} from '@musonic/core/server';
import {useSettingsStore} from '../store/settingsStore';

export class MembersError extends Error {
  constructor(public status: number) {
    super(`playlist members ${status}`);
  }
}

async function call(playlistId: string, method: string, user?: string, body?: unknown): Promise<PlaylistMembers> {
  const {servers, activeServerId} = useSettingsStore.getState();
  const server = servers.find(s => s.id === activeServerId);
  if (!server?.apiKey) throw new MembersError(0);
  const root = server.url.replace(/\/+$/, '').replace(/\/rest$/, '');
  const path = `/v1/playlists/${encodeURIComponent(playlistId)}/members${user ? `/${encodeURIComponent(user)}` : ''}`;
  const headers: Record<string, string> = {Authorization: `Bearer ${server.apiKey}`};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(root + path, {method, headers, body: body === undefined ? undefined : JSON.stringify(body)});
  } catch {
    throw new MembersError(0);
  }
  if (!res.ok) throw new MembersError(res.status);
  return (await res.json()) as PlaylistMembers;
}

export const playlistMembers = (playlistId: string) => call(playlistId, 'GET');

/** 422: no such account; 403: this account may not share. */
export const invite = (playlistId: string, username: string) => call(playlistId, 'PUT', undefined, {username: username.trim()});

/** Takes an account out of the playlist (its id); its own: leaves. */
export const removeMember = (playlistId: string, userId: string) => call(playlistId, 'DELETE', userId);

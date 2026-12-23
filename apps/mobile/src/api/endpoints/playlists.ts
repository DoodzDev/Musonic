/**
 * @file playlists.ts
 * @description Subsonic playlist API endpoints: list, get, create, update,
 *   replace (full reorder/removal), and delete playlists.
 * @author DoodzProg
 * @version 1.0.1
 * @license CC-BY-NC-4.0
 */
import {subsonicGet} from '../client';
import type {SubsonicPlaylist, SubsonicSong} from '../types';

export async function getPlaylists(): Promise<SubsonicPlaylist[]> {
  const res = await subsonicGet<any>('getPlaylists.view');
  return res.playlists?.playlist ?? [];
}

export async function getPlaylist(id: string): Promise<{playlist: SubsonicPlaylist; songs: SubsonicSong[]}> {
  const res = await subsonicGet<any>('getPlaylist.view', {id});
  return {
    playlist: res.playlist,
    songs: res.playlist?.entry ?? [],
  };
}

export async function createPlaylist(name: string, songIds: string[] = []): Promise<SubsonicPlaylist> {
  const res = await subsonicGet<any>('createPlaylist.view', {
    name,
    songId: songIds,
  });
  return res.playlist;
}

export async function updatePlaylist(
  id: string,
  name?: string,
  songIdsToAdd?: string[],
  songIndexesToRemove?: number[],
  comment?: string,
  /** The song at each removed position: Musonic Server finds it if the playlist changed meanwhile. */
  songIdsRemoved?: string[],
) {
  const params: Record<string, unknown> = {playlistId: id};
  if (name !== undefined) params.name = name;
  if (comment !== undefined) params.comment = comment;
  if (songIdsToAdd?.length) params.songIdToAdd = songIdsToAdd;
  if (songIndexesToRemove?.length) params.songIndexToRemove = songIndexesToRemove;
  if (songIdsRemoved?.length) params.songIdRemoved = songIdsRemoved;
  await subsonicGet('updatePlaylist.view', params);
}

/** `seen`: its `changed` when it was read; Musonic Server then keeps what others added since. */
export async function replacePlaylist(id: string, songIds: string[], seen?: string): Promise<void> {
  await subsonicGet('createPlaylist.view', {
    playlistId: id,
    songId: songIds,
    ...(seen ? {seen} : {}),
  });
}

export async function deletePlaylist(id: string) {
  await subsonicGet('deletePlaylist.view', {id});
}

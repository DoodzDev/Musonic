/**
 * @file JamLyrics.tsx
 * @description While the account's Jam goes on (ADR-035), sends the server the lyrics of the
 *   song this browser plays, for the guests' page: found as the player finds them, so the
 *   guests' browsers ask nothing from another site. Shows nothing.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import { useEffect } from 'react';
import type { Song } from '@musonic/core';
import { useApp } from '../context/AppContext.tsx';
import { v1 } from '../lib/musonicApi.ts';
import { useLyrics } from './useLyrics.ts';

export function JamLyrics({ song }: { song: Song }) {
  const { session } = useApp();
  const lyrics = useLyrics(song);
  const data = lyrics.status === 'ready' ? lyrics.data : null;
  useEffect(() => {
    if (!data) return;
    const sent = { synced: data.synced, source: data.source, lines: data.line };
    void v1(session, '/v1/me/jam/lyrics', { method: 'PUT', body: { track: song.id, lyrics: sent } }).catch(() => {});
  }, [session, song.id, data]);
  return null;
}

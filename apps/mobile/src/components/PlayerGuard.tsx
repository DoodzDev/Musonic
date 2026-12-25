/**
 * @file PlayerGuard.tsx
 * @description Around the players: a song that cannot be shown leaves the rest of the app on
 *   screen, and the next song is tried again.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import React from 'react';
import {useActiveTrack} from '../services/player';
import ErrorBoundary from './ErrorBoundary';

export default function PlayerGuard({children}: {children: React.ReactNode}) {
  return <ErrorBoundary resetOn={useActiveTrack()?.id}>{children}</ErrorBoundary>;
}

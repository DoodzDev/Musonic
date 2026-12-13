/**
 * @file AppContext.tsx
 * @description Logged-in session, API client and request cache shared by every page.
 * @author DoodzProg
 * @version 0.2.0
 * @license CC-BY-NC-4.0
 */

import { createContext, useContext } from 'react';
import type { MemoryCache, SubsonicClient, SubsonicSession } from '@musonic/core';

export interface AppContextValue {
  session: SubsonicSession;
  client: SubsonicClient;
  cache: MemoryCache;
  logout: () => void;
  /** Other accounts of this browser, as in the app. */
  accounts: SubsonicSession[];
  switchAccount: (account: SubsonicSession) => void;
  /** Opens the sign-in form; the current account stays until another one signs in. */
  addAccount: () => void;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used inside AppContext');
  return value;
}

/**
 * @file webApp.ts
 * @description Whether this server hosts Musonic Web (`/app/`): the public pages of the console
 *   lead to it. The copy on musonic.doodz.dev cannot reach a server without HTTPS.
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

import { useEffect, useState } from 'react';
import { api } from './api.ts';

const ONLINE = 'https://musonic.doodz.dev/app/';

/** Address of the web player to open; `null` until known, or when none can reach this server. */
export function useWebApp(): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const online = location.protocol === 'https:' ? ONLINE : null;
    api<{ webApp?: boolean }>('/v1/setup', { auth: false })
      .then((r) => setUrl(r.webApp ? `${location.origin}/app/` : online))
      .catch(() => setUrl(online));
  }, []);
  return url;
}

/**
 * @file useDownloadStatuses.ts
 * @description The status of each download in progress (queued, downloading,
 *   error), without its progress. A track list only needs the status: the
 *   progress changes every 300 ms during a download, and reading it redrew
 *   every row of the list each time (AUD-018 C2).
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import {useShallow} from 'zustand/react/shallow';
import {useDownloadStore} from '../store/downloadStore';

export function useDownloadStatuses(): Record<string, string> {
  return useDownloadStore(
    useShallow(s => {
      const out: Record<string, string> = {};
      for (const [id, d] of Object.entries(s.activeDownloads)) if (d) out[id] = d.status;
      return out;
    }),
  );
}

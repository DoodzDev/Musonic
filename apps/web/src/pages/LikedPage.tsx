/**
 * @file LikedPage.tsx
 * @description Liked songs, as a playlist-like page, with the app's entry to
 *   "Recommended for you" above the songs.
 * @author DoodzProg
 * @version 0.2.0
 * @license CC-BY-NC-4.0
 */

import { Link } from 'react-router';
import { isExternalId, type Song } from '@musonic/core';
import { SparkleIcon } from '../components/icons/SparkleIcon.tsx';
import { Icon } from '@musonic/icons';
import { CollectionHeader, PageStatus } from '../components/CollectionHeader.tsx';
import { LikedCover } from '../components/LikedCover.tsx';
import { TrackTable } from '../components/TrackTable.tsx';
import { useApp } from '../context/AppContext.tsx';
import { TTL_SHORT, useCachedQuery } from '../hooks/useCachedQuery.ts';
import { tr } from '../i18n/index.ts';
import { formatTotal } from '../lib/format.ts';
import { usePlayer } from '../player/PlayerContext.tsx';
import { keys } from '../player/usePlayItem.ts';
import { downloadSongs, downloads, downloading, offlineSupported } from '../lib/offline.ts';
import { toast } from '../lib/toast.ts';

export function LikedPage() {
  const { client, session } = useApp();
  const { playSongs } = usePlayer();
  const query = useCachedQuery(keys.starred, TTL_SHORT, () => client.getStarred());
  if (query.status !== 'ready') return <PageStatus status={query.status} />;
  const songs = query.data.song;
  const total = songs.reduce((sum, s) => sum + (s.duration ?? 0), 0);

  return (
    <div className="page">
      <CollectionHeader
        art={<LikedCover size={208} className="cover-hero" />}
        eyebrow={tr.page.playlist}
        title={tr.page.likedSongs}
        meta={tr.page.meta([session.username, tr.page.titles(songs.length), formatTotal(total)])}
        onPlay={() => playSongs(songs, undefined, 'liked')}
        canPlay={songs.length > 0}
        extra={offlineSupported && songs.length > 0 ? <DownloadAll songs={songs} /> : undefined}
      />
      {songs.length > 0 && (
        <Link to="/liked/recommendations" className="reco-entry">
          <span className="reco-entry-icon"><SparkleIcon size={18} /></span>
          <span className="item-text">
            <span className="item-title">{tr.recommendations.entry}</span>
            <span className="item-sub">{tr.recommendations.entrySub}</span>
          </span>
          <Icon name="chevron-right" size={16} />
        </Link>
      )}
      {songs.length ? <TrackTable songs={songs} sourceId="liked" label={tr.page.likedSongs} /> : <p className="muted">{tr.page.empty}</p>}
    </div>
  );
}

/** Keeps every liked song in this browser, as the app's download button on Liked Songs. */
function DownloadAll({ songs }: { songs: Song[] }) {
  const { client } = useApp();
  const kept = new Set(downloads.use().map((s) => s.id));
  const busy = downloading.use().length > 0;
  const missing = songs.filter((s) => !kept.has(s.id) && !isExternalId(s.id));
  const done = missing.length === 0;
  return (
    <button
      type="button"
      className="btn-quiet btn-with-icon"
      disabled={done || busy}
      aria-busy={busy}
      onClick={() => {
        toast(tr.offline.started(missing.length));
        void downloadSongs(client, missing).then((n) => toast(tr.offline.done(n)));
      }}>
      <Icon name={done ? 'download-status' : 'download'} size={18} /> {done ? tr.offline.kept : busy ? tr.offline.downloading : tr.offline.download}
    </button>
  );
}

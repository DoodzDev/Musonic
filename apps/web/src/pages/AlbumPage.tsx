/**
 * @file AlbumPage.tsx
 * @description Album page: header, tracks and more albums by the same artist.
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

import { Link, useParams } from 'react-router';
import { CollectionHeader, PageStatus } from '../components/CollectionHeader.tsx';
import { Cover } from '../components/Cover.tsx';
import { Shelf } from '../components/Shelf.tsx';
import { TrackTable } from '../components/TrackTable.tsx';
import { useApp } from '../context/AppContext.tsx';
import { TTL_LONG, TTL_SHORT, useCachedQuery } from '../hooks/useCachedQuery.ts';
import { tr } from '../i18n/index.ts';
import { formatTotal } from '../lib/format.ts';
import { usePlayer } from '../player/PlayerContext.tsx';
import { keys } from '../player/usePlayItem.ts';
import { ItemMoreButton } from '../components/ItemMoreButton.tsx';
import { QualityBadge, RoundAction, TopMoreButton } from '../components/DetailActions.tsx';
import { useItemMenu } from '../hooks/useItemMenu.tsx';
import { qualityLabel } from '../lib/quality.ts';
import { CheckIcon } from '../components/icons/CheckIcon.tsx';
import { DotsHorizontalIcon } from '../components/icons/DotsHorizontalIcon.tsx';
import { DownloadIcon } from '../components/icons/DownloadIcon.tsx';
import { PlusIcon } from '../components/icons/PlusIcon.tsx';
import { useIsPhone } from '../hooks/useIsPhone.ts';
import { downloading, downloads, downloadSongs, offlineSupported } from '../lib/offline.ts';
import { toast } from '../lib/toast.ts';
import { usePlaylistActions } from '../player/usePlaylistActions.ts';
import type { AlbumWithSongs } from '@musonic/core';

/** Phone, as the app: Add (to the library), Download, More, in round buttons under Play. */
function AlbumPhoneActions({ album }: { album: AlbumWithSongs }) {
  const { client } = useApp();
  const actions = usePlaylistActions();
  const starred = useCachedQuery(keys.starred, TTL_SHORT, () => client.getStarred());
  const kept = downloads.use();
  const busy = downloading.use();
  const { open, menu } = useItemMenu({ type: 'album', album }, album.song);
  const inLibrary = starred.status === 'ready' && starred.data.album.some((a) => a.id === album.id);
  const keptIds = new Set(kept.map((s) => s.id));
  const allKept = album.song.length > 0 && album.song.every((s) => keptIds.has(s.id));
  const fetching = album.song.some((s) => busy.includes(s.id));
  return (
    <>
      <RoundAction
        icon={inLibrary ? <CheckIcon size={20} strokeWidth={2.6} /> : <PlusIcon size={20} strokeWidth={2.6} />}
        label={inLibrary ? tr.page.added : tr.page.add}
        active={inLibrary}
        disabled={starred.status !== 'ready'}
        onClick={() =>
          void actions.setInLibrary('album', album.id, !inLibrary).then((ok) =>
            toast(ok ? (inLibrary ? tr.library.removedFromLibrary : tr.library.addedToLibrary) : tr.library.failed),
          )
        }
      />
      {offlineSupported && (
        <RoundAction
          icon={<DownloadIcon size={20} />}
          label={allKept ? tr.page.downloaded : fetching ? tr.offline.downloading : tr.offline.download}
          active={allKept}
          disabled={allKept || fetching}
          onClick={() => {
            toast(tr.offline.started(album.song.length));
            void downloadSongs(client, album.song).then((n) => toast(tr.offline.done(n)));
          }}
        />
      )}
      <RoundAction icon={<DotsHorizontalIcon size={20} />} label={tr.page.more} onClick={open} />
      {menu}
    </>
  );
}

export function AlbumPage() {
  const { id = '' } = useParams();
  const { client } = useApp();
  const { playSongs } = usePlayer();
  const phone = useIsPhone();
  const query = useCachedQuery(keys.album(id), TTL_LONG, () => client.getAlbum(id));
  const artistId = query.status === 'ready' ? query.data.artistId : undefined;
  const artist = useCachedQuery(artistId ? keys.artist(artistId) : null, TTL_LONG, () => client.getArtist(artistId ?? ''));

  if (query.status !== 'ready') return <PageStatus status={query.status} />;
  const album = query.data;
  const source = `album:${album.id}`;
  const more = artist.status === 'ready' ? artist.data.album.filter((a) => a.id !== album.id) : [];
  const total = album.duration ?? album.song.reduce((sum, s) => sum + (s.duration ?? 0), 0);
  const quality = album.song[0] ? qualityLabel(album.song[0]) : null;

  return (
    <div className="page">
      <CollectionHeader
        art={<Cover coverArt={album.coverArt} size={208} className="cover-hero" eager />}
        eyebrow={tr.page.album}
        title={album.name}
        meta={
          <>
            {album.artistId ? <Link to={`/artist/${album.artistId}`} className="strong link">{album.artist}</Link> : album.artist}
            {' · '}
            {tr.page.meta([album.year ? String(album.year) : undefined, tr.page.titles(album.song.length), formatTotal(total)])}
          </>
        }
        byline={album.artistId ? <Link to={`/artist/${album.artistId}`} className="link">{album.artist}</Link> : album.artist}
        phoneMeta={
          <>
            {tr.page.meta([album.genre, album.year ? String(album.year) : undefined])}
            {quality && <QualityBadge label={quality} />}
          </>
        }
        phoneActions={<AlbumPhoneActions album={album} />}
        backdrop={album.coverArt ? client.coverArtUrl(album.coverArt, 300) : undefined}
        onPlay={() => playSongs(album.song, undefined, source)}
        canPlay={album.song.length > 0}
        extra={phone ? undefined : <ItemMoreButton item={{ type: 'album', album }} list={album.song} />}
      />
      {phone && <TopMoreButton item={{ type: 'album', album }} list={album.song} />}
      <TrackTable songs={album.song} sourceId={source} label={album.name} showAlbum={false} showCover={false} numbering="track" albumArtist={album.artist} />
      {phone && album.song.length > 0 && (
        // As the app, under the tracks: how many and how long, and the year.
        <p className="detail-footer">
          {tr.page.meta([tr.page.titles(album.song.length), formatTotal(total)])}
          {album.year ? <><br />{tr.page.released(album.year)}</> : null}
        </p>
      )}
      {more.length > 0 && album.artist && (
        <Shelf title={tr.page.moreBy(album.artist)} items={more.map((a) => ({ type: 'album', album: a }))} />
      )}
    </div>
  );
}

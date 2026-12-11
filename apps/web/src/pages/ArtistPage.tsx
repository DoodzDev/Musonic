/**
 * @file ArtistPage.tsx
 * @description Artist page: popular tracks, discography and similar artists; its radio.
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

import { useState } from 'react';
import { useParams } from 'react-router';
import type { CardItem } from '@musonic/core';
import { CollectionHeader, PageStatus } from '../components/CollectionHeader.tsx';
import { Cover } from '../components/Cover.tsx';
import { Shelf } from '../components/Shelf.tsx';
import { TrackTable } from '../components/TrackTable.tsx';
import { useApp } from '../context/AppContext.tsx';
import { TTL_LONG, useCachedQuery } from '../hooks/useCachedQuery.ts';
import { tr } from '../i18n/index.ts';
import { usePlayItem, keys } from '../player/usePlayItem.ts';
import { usePlayer } from '../player/PlayerContext.tsx';
import { RadioIcon } from '../components/icons/RadioIcon.tsx';
import { toast } from '../lib/toast.ts';

const POPULAR_SHOWN = 5;

export function ArtistPage() {
  const { id = '' } = useParams();
  const { client } = useApp();
  const play = usePlayItem();
  const { startRadio } = usePlayer();
  const [radioBusy, setRadioBusy] = useState(false);
  const query = useCachedQuery(keys.artist(id), TTL_LONG, () => client.getArtist(id));
  const name = query.status === 'ready' ? query.data.name : null;
  const top = useCachedQuery(name ? keys.topSongs(name) : null, TTL_LONG, () => client.getTopSongs(name ?? '', 20));
  const info = useCachedQuery(keys.artistInfo(id), TTL_LONG, () => client.getArtistInfo(id, 12));

  if (query.status !== 'ready') return <PageStatus status={query.status} />;
  const artist = query.data;
  const albums = artist.album.slice().sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
  const popular = top.status === 'ready' ? top.data.slice(0, POPULAR_SHOWN) : [];
  const similar: CardItem[] = info.status === 'ready'
    ? info.data.similarArtist.filter((a) => a.id).map((a) => ({ type: 'artist', artist: a }))
    : [];

  return (
    <div className="page">
      <CollectionHeader
        art={<Cover coverArt={artist.coverArt} fallbackCoverArt={albums[0]?.coverArt} size={208} round className="cover-hero" eager placeholder={artist.name.slice(0, 1)} />}
        eyebrow={tr.page.artist}
        title={artist.name}
        meta={tr.page.albums(artist.album.length)}
        onPlay={() => void play({ type: 'artist', artist, fallbackCoverArt: albums[0]?.coverArt })}
        canPlay={artist.album.length > 0}
        extra={
          <button
            type="button"
            className="btn-quiet btn-with-icon"
            disabled={radioBusy}
            aria-busy={radioBusy}
            onClick={async () => {
              setRadioBusy(true);
              toast(tr.trackMenu.radioStarting);
              const ok = await startRadio(artist.id);
              setRadioBusy(false);
              if (!ok) toast(tr.trackMenu.radioEmpty);
            }}
          >
            <RadioIcon size={18} color="currentColor" /> {tr.trackMenu.startRadio}
          </button>
        }
      />
      {popular.length > 0 && (
        <section className="shelf">
          <header className="shelf-head"><h2>{tr.page.popular}</h2></header>
          <TrackTable songs={popular} sourceId={`artist:${artist.id}`} label={tr.page.popular} />
        </section>
      )}
      {albums.length > 0 && <Shelf title={tr.page.discography} items={albums.map((a) => ({ type: 'album', album: a }))} wrap />}
      {similar.length > 0 && <Shelf title={tr.page.similarArtists} items={similar} />}
    </div>
  );
}

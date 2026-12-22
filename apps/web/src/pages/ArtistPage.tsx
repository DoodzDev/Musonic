/**
 * @file ArtistPage.tsx
 * @description Artist page: popular tracks, discography (all, albums, singles, compilations),
 *   albums of others it appears on and similar artists; its radio.
 * @author DoodzProg
 * @version 0.2.0
 * @license CC-BY-NC-4.0
 */

import { useState } from 'react';
import { useParams } from 'react-router';
import type { Album, CardItem } from '@musonic/core';
import { CollectionHeader, PageStatus } from '../components/CollectionHeader.tsx';
import { Cover } from '../components/Cover.tsx';
import { Shelf } from '../components/Shelf.tsx';
import { TrackTable } from '../components/TrackTable.tsx';
import { useApp } from '../context/AppContext.tsx';
import { TTL_LONG, useCachedQuery } from '../hooks/useCachedQuery.ts';
import { tr } from '../i18n/index.ts';
import { usePlayItem, keys, ARTIST_TOP } from '../player/usePlayItem.ts';
import { usePlayer } from '../player/PlayerContext.tsx';
import { RadioIcon } from '../components/icons/RadioIcon.tsx';
import { PlayIcon } from '../components/icons/PlayIcon.tsx';
import { ShuffleIcon } from '../components/icons/ShuffleIcon.tsx';
import { useIsPhone } from '../hooks/useIsPhone.ts';
import { useSetPageTitle } from '../lib/pageTitle.ts';
import { toast } from '../lib/toast.ts';
import { TopMoreButton } from '../components/DetailActions.tsx';
import { ItemMoreButton } from '../components/ItemMoreButton.tsx';

/** Popular songs shown at first, then after "Show more" (all of them after "See all"). */
const POPULAR_SHOWN = 5;
const POPULAR_MORE = 10;

type Releases = 'all' | 'albums' | 'singles' | 'compilations';

const fold = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const isOnline = (id: string) => id.startsWith('dz-') || id.startsWith('ext-');

/** A compilation (its flag, or the online catalog's release type). */
function isCompilation(a: Album): boolean {
  return !!a.isCompilation || (a.releaseTypes ?? []).some((t) => ['compile', 'compilation'].includes(t.toLowerCase()));
}

/** A single or EP (from its release type, else from its size). */
function isSingle(a: Album): boolean {
  const types = (a.releaseTypes ?? []).map((t) => t.toLowerCase());
  if (types.length) return types.some((t) => t === 'single' || t === 'ep');
  return (a.songCount ?? 99) <= 3;
}

/** Releases newest first, each title once (the library copy, else the fullest edition). */
function releases(albums: readonly Album[], kind: Releases): Album[] {
  const byTitle = new Map<string, Album>();
  for (const a of albums) {
    const had = byTitle.get(fold(a.name));
    if (!had || (isOnline(had.id) && !isOnline(a.id))
      || (isOnline(had.id) === isOnline(a.id) && (a.songCount ?? 0) > (had.songCount ?? 0))) byTitle.set(fold(a.name), a);
  }
  return [...byTitle.values()]
    .filter((a) => kind === 'all' || kind === (isCompilation(a) ? 'compilations' : isSingle(a) ? 'singles' : 'albums'))
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
}

export function ArtistPage() {
  const { id = '' } = useParams();
  const { client } = useApp();
  const play = usePlayItem();
  const { startRadio, modes, cycleShuffle } = usePlayer();
  const phone = useIsPhone();
  const [radioBusy, setRadioBusy] = useState(false);
  const [shown, setShown] = useState(POPULAR_SHOWN);
  const [kind, setKind] = useState<Releases>('all');
  const query = useCachedQuery(keys.artist(id), TTL_LONG, () => client.getArtist(id));
  const name = query.status === 'ready' ? query.data.name : null;
  const top = useCachedQuery(name ? keys.topSongs(name) : null, TTL_LONG, () => client.getTopSongs(name ?? '', ARTIST_TOP));
  const info = useCachedQuery(keys.artistInfo(id), TTL_LONG, () => client.getArtistInfo(id, 12));
  useSetPageTitle(phone ? name : null);

  if (query.status !== 'ready') return <PageStatus status={query.status} />;
  const artist = query.data;
  const albums = releases(artist.album, kind);
  const ranking = top.status === 'ready' ? top.data : [];
  const popular = ranking.slice(0, shown);
  const hasSingles = artist.album.some(isSingle);
  const hasCompilations = artist.album.some(isCompilation);
  const kinds: Releases[] = ['all', 'albums', 'singles', ...(hasCompilations ? ['compilations' as const] : [])];
  const appearsOn: CardItem[] = (artist.appearsOn ?? []).map((a) => ({ type: 'album', album: a }));
  const own = artist.album.filter((a) => !isOnline(a.id)).length;
  const similar: CardItem[] = info.status === 'ready'
    ? info.data.similarArtist.filter((a) => a.id).map((a) => ({ type: 'artist', artist: a }))
    : [];

  const playArtist = () => void play({ type: 'artist', artist, fallbackCoverArt: albums[0]?.coverArt });
  const radio = async () => {
    setRadioBusy(true);
    toast(tr.trackMenu.radioStarting);
    const ok = await startRadio(artist.id);
    setRadioBusy(false);
    if (!ok) toast(tr.trackMenu.radioEmpty);
  };
  const subtitle = tr.page.albums(own || releases(artist.album, 'all').length);

  return (
    <div className="page">
      {phone ? (
        // As the app: the photo across the screen with the name on it, then a compact row
        // (Radio at the left, Shuffle and a round Play at the right).
        <>
          <header className="artist-hero">
            <Cover coverArt={artist.coverArt} fallbackCoverArt={albums[0]?.coverArt} size={600} className="artist-hero-photo" eager placeholder={artist.name.slice(0, 1)} />
            <div className="artist-hero-text">
              <h1>{artist.name}</h1>
              <p>{subtitle}</p>
            </div>
          </header>
          <div className="artist-play-row">
            <button type="button" className="artist-radio" disabled={radioBusy} aria-busy={radioBusy} onClick={() => void radio()} aria-label={tr.trackMenu.startRadio}>
              <RadioIcon size={18} color="currentColor" /> {tr.page.radio}
            </button>
            <button
              type="button"
              className={'artist-shuffle' + (modes.shuffle !== 'off' ? ' is-on' : '')}
              onClick={cycleShuffle}
              aria-label={tr.player.shuffle[modes.shuffle]}
              title={tr.player.shuffle[modes.shuffle]}>
              <ShuffleIcon mode={modes.shuffle} size={24} />
            </button>
            <button type="button" className="artist-play" disabled={artist.album.length === 0} onClick={playArtist} aria-label={tr.page.play}>
              <PlayIcon size={22} color="currentColor" />
            </button>
          </div>
          <TopMoreButton item={{ type: 'artist', artist, fallbackCoverArt: albums[0]?.coverArt }} />
        </>
      ) : (
      <CollectionHeader
        art={<Cover coverArt={artist.coverArt} fallbackCoverArt={albums[0]?.coverArt} size={208} round className="cover-hero" eager placeholder={artist.name.slice(0, 1)} />}
        eyebrow={tr.page.artist}
        title={artist.name}
        meta={subtitle}
        onPlay={playArtist}
        canPlay={artist.album.length > 0}
        extra={
          <>
            <button
              type="button"
              className="btn-quiet btn-with-icon"
              disabled={radioBusy}
              aria-busy={radioBusy}
              onClick={() => void radio()}
            >
              <RadioIcon size={18} color="currentColor" /> {tr.trackMenu.startRadio}
            </button>
            <ItemMoreButton item={{ type: 'artist', artist, fallbackCoverArt: albums[0]?.coverArt }} />
          </>
        }
      />
      )}
      {popular.length > 0 && (
        <section className="shelf">
          <header className="shelf-head shelf-head-row">
            <span className="shelf-titles"><h2>{phone ? tr.page.popularShort : tr.page.popular}</h2></span>
            {ranking.length > shown && (
              <button type="button" className="see-all" onClick={() => setShown(ranking.length)}>{phone ? tr.page.seeAllShort : tr.search.seeAll}</button>
            )}
          </header>
          <TrackTable songs={popular} sourceId={`artist:${artist.id}`} label={tr.page.popular} pageArtist={artist.name} />
          {ranking.length > POPULAR_SHOWN && (
            <button type="button" className="btn-quiet show-more" onClick={() => setShown((n) => (n > POPULAR_SHOWN ? POPULAR_SHOWN : POPULAR_MORE))}>
              {shown > POPULAR_SHOWN ? tr.page.showLess : tr.page.showMore}
            </button>
          )}
        </section>
      )}
      {artist.album.length > 0 && (
        <Shelf
          // As the app on a phone: "Releases", the chips under the title, one row of cards with their year.
          title={phone ? tr.page.releases : tr.page.discography}
          items={albums.map((a) => ({ type: 'album', album: a }))}
          wrap={!phone}
          subOf={phone ? (item) => (item.type === 'album' && item.album.year ? String(item.album.year) : '') : undefined}
          action={(hasSingles || hasCompilations) && artist.album.length > 1 ? (
            <div className="chips" role="radiogroup" aria-label={tr.page.discography}>
              {kinds.map((k) => (
                <button key={k} type="button" role="radio" aria-checked={kind === k} className={'chip' + (kind === k ? ' is-on' : '')} onClick={() => setKind(k)}>
                  {tr.page.releaseKinds[k]}
                </button>
              ))}
            </div>
          ) : undefined}
        />
      )}
      {appearsOn.length > 0 && <Shelf title={tr.page.appearsOn} items={appearsOn} />}
      {similar.length > 0 && <Shelf title={tr.page.similarArtists} items={similar} />}
    </div>
  );
}

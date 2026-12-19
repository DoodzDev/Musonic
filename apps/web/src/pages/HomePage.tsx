/**
 * @file HomePage.tsx
 * @description Personalized home: quick access tiles and rotating shelves (see RMP-002 § 2).
 * @author DoodzProg
 * @version 0.2.0
 * @license CC-BY-NC-4.0
 */

import { Fragment, useState } from 'react';
import { type CardItem, type Playlist, type RecentPlay, type Shelf as ShelfData, type ShelfKind } from '@musonic/core';
import { ForYouCard, QuickTile } from '../components/Card.tsx';
import { useOnlineHome } from '../hooks/useOnlineHome.ts';
import { describe } from '../components/cardModel.ts';
import { PageStatus } from '../components/CollectionHeader.tsx';
import { Shelf } from '../components/Shelf.tsx';
import { useHomeFeed } from '../hooks/useHomeFeed.ts';
import { tr } from '../i18n/index.ts';
import { RecapBanner } from '../components/RecapBanner.tsx';
import { useApp } from '../context/AppContext.tsx';
import { recentCard, useRecentPlays } from '../lib/recentPlays.ts';

type Filter = 'all' | 'playlists' | 'albums' | 'artists';

const t = tr.home;

const SHOWN: Record<Filter, ShelfKind[]> = {
  all: ['albums', 'artists', 'songs', 'mixes'],
  playlists: ['mixes'],
  albums: ['albums'],
  artists: ['artists'],
};

function quickFor(filter: Filter, items: CardItem[]): CardItem[] {
  if (filter === 'all') return items;
  if (filter === 'playlists') return items.filter((i) => i.type === 'playlist' || i.type === 'liked');
  if (filter === 'albums') return items.filter((i) => i.type === 'album');
  return [];
}

/** Cards of "Recently played" at most, as in the app. */
const RECENT_SHOWN = 12;

/**
 * "Recently played" as in the app (#18): what the account launched (kept by Musonic Server for
 * every device), then the server's recently played albums not already there.
 */
function withRecent(shelves: ShelfData[], plays: RecentPlay[] | null, quickAccess: CardItem[]): ShelfData[] {
  if (!plays?.length) return shelves;
  const liked = quickAccess.find((i) => i.type === 'liked');
  const playlists: Playlist[] = quickAccess.flatMap((i) => (i.type === 'playlist' ? [i.playlist] : []));
  const items = plays.flatMap((p) => recentCard(p, liked?.type === 'liked' ? liked.count : 0, playlists) ?? []);
  const played = new Set(plays.filter((p) => p.kind === 'album').map((p) => p.id));
  const index = shelves.findIndex((s) => s.id === 'recent');
  for (const i of index >= 0 ? shelves[index].items : []) {
    if (i.type === 'album' && !played.has(i.album.id)) items.push(i);
  }
  const recent: ShelfData = { id: 'recent', kind: 'albums', items: items.slice(0, RECENT_SHOWN) };
  return index >= 0 ? shelves.map((s, i) => (i === index ? recent : s)) : [recent, ...shelves];
}

function dayLabel(date: Date): string {
  return new Intl.DateTimeFormat(tr.locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
}

export function HomePage() {
  const [filter, setFilter] = useState<Filter>('all');
  const [today] = useState(() => new Date());
  const feed = useHomeFeed();
  const online = useOnlineHome(feed.status === 'ready' ? feed.data.shelves : null);
  const { client } = useApp();
  const plays = useRecentPlays(client);

  if (feed.status !== 'ready') return <PageStatus status={feed.status} />;

  const quick = quickFor(filter, feed.data.quickAccess);
  const all = withRecent(feed.data.shelves, plays, feed.data.quickAccess);
  const shelves: ShelfData[] = all.filter((s) => SHOWN[filter].includes(s.kind));
  const empty = feed.data.quickAccess.length === 0 && all.length === 0;

  const showForYou = !!online?.forYou.length && (filter === 'all' || filter === 'albums');
  const showDiscover = !!online?.discover.length && (filter === 'all' || filter === 'artists');
  const onlineShelves = online && (
    <>
      {showForYou && (
        <section className="shelf">
          <header className="shelf-head">
            <span className="shelf-titles">
              <h2>{t.forYou}</h2>
              {online.basedOn.length > 0 && <p>{t.forYouFrom(online.basedOn.join(', '))}</p>}
            </span>
          </header>
          <div className="foryou-row">
            {online.forYou.map((album) => (
              <ForYouCard key={album.id} album={album} />
            ))}
          </div>
        </section>
      )}
      {showDiscover && <Shelf title={t.discover} items={online.discover.map((artist) => ({ type: 'artist', artist }))} />}
    </>
  );

  return (
    <div className="page page-home">
      <header className="home-header">
        <div className="home-title">
          <span className="eyebrow">{dayLabel(today)}</span>
          <h1>{t.title}</h1>
        </div>
        <nav aria-label={t.filtersLabel} className="chips">
          {(Object.keys(t.filters) as Filter[]).map((f) => (
            <button key={f} type="button" className={'chip' + (f === filter ? ' is-on' : '')} aria-pressed={f === filter} onClick={() => setFilter(f)}>
              {t.filters[f]}
            </button>
          ))}
        </nav>
      </header>

      <RecapBanner />

      {empty && <p className="muted">{t.empty}</p>}

      {quick.length > 0 && (
        <section aria-label={t.quickAccess} className="quick-grid">
          {quick.map((item) => (
            <QuickTile key={describe(item).key} item={item} />
          ))}
        </section>
      )}

      {shelves.map((shelf) => (
        <Fragment key={shelf.id}>
          <Shelf title={t.shelves[shelf.id](shelf.context)} subtitle={t.subtitles[shelf.id]} items={shelf.items} plays={shelf.id === 'recent'} />
          {/* As the app: the online shelves come right after "Recently played". */}
          {shelf.id === 'recent' && onlineShelves}
        </Fragment>
      ))}
      {!shelves.some((s) => s.id === 'recent') && onlineShelves}
    </div>
  );
}

/**
 * @file SearchPage.tsx
 * @description Search in the library. Empty field: discovery shelves (For you,
 *   In the same style as …, Artists to discover: artists like the ones played,
 *   never them, a new pick on every visit, as the app). While
 *   typing: All / Tracks / Albums / Artists; each list loads its next page by itself at the bottom, so a broad query
 *   ("michael") goes as far as the server has results. A track found plays
 *   alone, then autoplay follows (same rule as the mobile app, A8).
 * @author DoodzProg
 * @version 0.7.0
 * @license CC-BY-NC-4.0
 */

import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { bestArtist, foldName, type Album, type Artist, type CardItem, type SearchResult, type Song } from '@musonic/core';
import { Shelf } from '../components/Shelf.tsx';
import { TrackTable } from '../components/TrackTable.tsx';
import { SearchIcon } from '../components/icons/SearchIcon.tsx';
import { PodcastShelf } from '../components/PodcastShelf.tsx';
import { useApp } from '../context/AppContext.tsx';
import { lang, tr as i18n } from '../i18n/index.ts';
import { useMusonicServer } from '../lib/musonicApi.ts';
import { TTL_LONG, TTL_SHORT, useCachedQuery } from '../hooks/useCachedQuery.ts';
import { ARTIST_TOP, keys } from '../player/usePlayItem.ts';
import { usePlayer } from '../player/PlayerContext.tsx';
import { RadioIcon } from '../components/icons/RadioIcon.tsx';
import { toast } from '../lib/toast.ts';
import { useIsPhone } from '../hooks/useIsPhone.ts';

const tr = i18n;
const t = tr.search;
type Filter = 'all' | 'songs' | 'albums' | 'artists' | 'podcasts';
/** Hits of the artist found shown under it (as streaming services do). */
const HITS = 4;
const FILTERS: Filter[] = ['all', 'songs', 'albums', 'artists', 'podcasts'];
const DEBOUNCE_MS = 250;
const PAGE = { songs: 100, albums: 50, artists: 50 };
const PREVIEW = { songs: 8, albums: 12, artists: 12 };
type Kind = keyof typeof PAGE;
const SECTION_FILTER: Record<Kind, Filter> = { songs: 'songs', albums: 'albums', artists: 'artists' };

/** Calls `onVisible` when the bottom of a list scrolls into view. */
function LoadMore({ onVisible }: { onVisible: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver((entries) => entries[0]?.isIntersecting && onVisible(), { rootMargin: '400px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [onVisible]);
  return <div ref={ref} className="load-more" aria-hidden="true" />;
}

/** Empty field: songs and artists like the ones you play, a new pick on every visit (as the app). */
function Proposals() {
  const { client } = useApp();
  const [round, setRound] = useState(0);
  const found = useCachedQuery(`discover:${round}`, TTL_SHORT, () => client.getDiscover());
  if (found.status === 'loading') return <p className="muted">{tr.page.loading}</p>;
  const d = found.status === 'ready' ? found.data : null;
  const songs = (list: Song[]): CardItem[] => list.map((song) => ({ type: 'song', song }));
  if (!d || (d.forYou.length === 0 && d.sameStyle.length === 0 && d.artists.length === 0)) {
    return <p className="muted">{t.discoverEmpty}</p>;
  }
  const again = (
    <button type="button" className="btn-tinted" onClick={() => setRound((r) => r + 1)}>
      {t.another}
    </button>
  );
  return (
    <>
      {d.forYou.length > 0 && <Shelf title={t.forYou} subtitle={t.forYouHint} items={songs(d.forYou)} action={again} />}
      {d.sameStyle.map((s) => (
        <Shelf key={s.artist} title={t.sameStyle(s.artist)} items={songs(s.songs)} />
      ))}
      {d.artists.length > 0 && (
        <Shelf title={t.artistsToDiscover} items={d.artists.map((artist) => ({ type: 'artist', artist }))} />
      )}
    </>
  );
}

export function SearchPage() {
  const { client, session } = useApp();
  const musonic = useMusonicServer(session);
  const [params, setParams] = useSearchParams();
  // On a phone the keyboard would hide the proposals: the field waits for a tap.
  const phone = useIsPhone();
  const [text, setText] = useState(params.get('q') ?? '');
  const [filter, setFilter] = useState<Filter>('all');
  const query = (params.get('q') ?? '').trim();
  const [more, setMore] = useState<{ query: string; songs: Song[]; albums: Album[]; artists: Artist[]; done: Record<Kind, boolean> }>(
    { query: '', songs: [], albums: [], artists: [], done: { songs: false, albums: false, artists: false } },
  );
  const loading = useRef<Kind | null>(null);
  const { startRadio } = usePlayer();

  // The URL follows what is typed (shareable, back button), after a short pause.
  useEffect(() => {
    const id = setTimeout(() => setParams(text.trim() ? { q: text.trim() } : {}, { replace: true }), DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [text, setParams]);

  const first = useCachedQuery(query ? `search:${query}` : null, TTL_SHORT, () => client.search(query, PAGE));
  // The directory of Musonic Server, searched in the listener's country (local shows first).
  const shows = useCachedQuery(query && musonic ? `searchPodcasts:${query}` : null, TTL_SHORT, () => client.searchPodcasts(query, lang === 'fr' ? 'fr' : 'us'));
  const base: SearchResult | null = first.status === 'ready' ? first.data : null;
  const extra = more.query === query ? more : { songs: [], albums: [], artists: [], done: { songs: false, albums: false, artists: false } };
  const lists = base && {
    songs: [...base.song, ...extra.songs],
    albums: [...base.album, ...extra.albums],
    artists: [...base.artist, ...extra.artists],
  };
  const exhausted = (kind: Kind) => !base || extra.done[kind] || (kind === 'songs' ? base.song : kind === 'albums' ? base.album : base.artist).length < PAGE[kind];

  async function loadMore(kind: Kind) {
    if (!lists || loading.current || exhausted(kind)) return;
    loading.current = kind;
    try {
      const counts = { songs: 0, albums: 0, artists: 0, [kind]: PAGE[kind] };
      const page = await client.search(query, counts, undefined, { [kind]: lists[kind].length });
      const got = kind === 'songs' ? page.song : kind === 'albums' ? page.album : page.artist;
      setMore((m) => {
        const cur = m.query === query ? m : { query, songs: [], albums: [], artists: [], done: { songs: false, albums: false, artists: false } };
        return { ...cur, query, [kind]: [...cur[kind], ...got], done: { ...cur.done, [kind]: got.length < PAGE[kind] } };
      });
    } catch {
      // Next scroll tries again.
    } finally {
      loading.current = null;
    }
  }

  // The artist the search most likely means (named as typed, else whose name starts with it,
  // else with a typo): shown first, with its hits and its radio.
  const best = filter === 'all' && lists ? bestArtist(lists.artists, query) : null;
  // Its hits: Musonic Server ranks them while it searches, so they are asked with the search
  // (ADR-036 B), for the text typed; for another name ("hans zim", "stromea") and with other
  // servers, once the artist is found.
  const typedIsBest = !best || foldName(best.name) === foldName(query);
  const hitsOf = musonic && query && typedIsBest ? query : best?.name;
  const hits = useCachedQuery(hitsOf ? keys.topSongs(hitsOf) : null, TTL_LONG, () => client.getTopSongs(hitsOf ?? '', ARTIST_TOP));
  const bestSongs = best && hits.status === 'ready' ? hits.data.slice(0, HITS) : [];

  const albums: CardItem[] = lists?.albums.map((album) => ({ type: 'album', album })) ?? [];
  const artists: CardItem[] = lists?.artists.map((artist) => ({ type: 'artist', artist })) ?? [];
  const nothing = lists && lists.songs.length + lists.albums.length + lists.artists.length === 0;
  const seeAll = (kind: Kind) =>
    filter === 'all' && lists && lists[kind].length > PREVIEW[kind] ? (
      <button type="button" className="see-all" onClick={() => setFilter(SECTION_FILTER[kind])}>{t.seeAll}</button>
    ) : null;

  return (
    <div className="page">
      <div className="page-heading">
        <h1 className="page-title">{t.title}</h1>
        <p className="page-subtitle">{t.discover}</p>
      </div>
      <label className="search-field">
        <SearchIcon size={20} />
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t.placeholder} aria-label={t.placeholder} autoFocus={!phone} />
      </label>

      {query && (
        <nav aria-label={t.filtersLabel} className="chips">
          {FILTERS.filter((f) => f !== 'podcasts' || musonic).map((f) => (
            <button key={f} type="button" className={'chip' + (f === filter ? ' is-on' : '')} aria-pressed={f === filter} onClick={() => setFilter(f)}>
              {t.filters[f]}
            </button>
          ))}
        </nav>
      )}

      {!query && <Proposals />}
      {query && first.status === 'loading' && <p className="muted">{tr.page.loading}</p>}
      {query && first.status === 'error' && <p className="muted">{tr.page.error}</p>}
      {nothing && <p className="muted">{t.nothing(query)}</p>}

      {best && (
        <>
          <Shelf
            title={t.bestResult}
            items={[{ type: 'artist', artist: best }]}
            action={
              <button
                type="button"
                className="btn-quiet btn-with-icon"
                onClick={async () => {
                  toast(tr.trackMenu.radioStarting);
                  if (!(await startRadio(best.id))) toast(tr.trackMenu.radioEmpty);
                }}
              >
                <RadioIcon size={18} color="currentColor" /> {t.artistRadio(best.name)}
              </button>
            }
          />
          {bestSongs.length > 0 && (
            <section className="shelf">
              <header className="shelf-head"><h2>{t.hitsOf(best.name)}</h2></header>
              <TrackTable songs={bestSongs} sourceId={`artist:${best.id}`} label={t.hitsOf(best.name)} />
            </section>
          )}
        </>
      )}
      {lists && (filter === 'all' || filter === 'songs') && lists.songs.length > 0 && (
        <section className="shelf">
          <header className="shelf-head shelf-head-row"><h2>{t.filters.songs}</h2>{seeAll('songs')}</header>
          <TrackTable songs={filter === 'all' ? lists.songs.slice(0, PREVIEW.songs) : lists.songs} sourceId="search" label={t.filters.songs} />
          {filter === 'songs' && !exhausted('songs') && <LoadMore onVisible={() => void loadMore('songs')} />}
        </section>
      )}
      {lists && (filter === 'all' || filter === 'albums') && albums.length > 0 && (
        <>
          <Shelf title={t.filters.albums} items={filter === 'all' ? albums.slice(0, PREVIEW.albums) : albums} wrap action={seeAll('albums')} />
          {filter === 'albums' && !exhausted('albums') && <LoadMore onVisible={() => void loadMore('albums')} />}
        </>
      )}
      {/^https?:\/\//i.test(query) && musonic && (
        <PodcastShelf title={tr.podcasts.feed} shows={[{ id: 'feed', title: tr.podcasts.openFeed, subtitle: query, feedUrl: query }]} />
      )}
      {shows.status === 'ready' && shows.data.shows.length > 0 && filter === 'podcasts' && (
        <PodcastShelf
          title={t.filters.podcasts}
          shows={shows.data.shows.map((s) => ({
            id: s.id,
            title: s.title,
            subtitle: s.author,
            feedUrl: s.feedUrl,
            imageUrl: s.imageUrl,
          }))}
        />
      )}
      {shows.status === 'ready' && shows.data.episodes.length > 0 && filter === 'podcasts' && (
        <section className="shelf">
          <header className="shelf-head"><h2>{tr.podcasts.foundEpisodes}</h2></header>
          <ol className="episode-list">
            {shows.data.episodes.map((e) => (
              <li key={`${e.feedUrl}|${e.title}`}>
                <Link className="episode-row" to={`/podcast/${e.showId}?feed=${encodeURIComponent(e.feedUrl)}${e.id ? `&episode=${e.id}` : ''}`}>
                  <span className="episode-date">{e.publishDate ? new Date(e.publishDate).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : ''}</span>
                  <span className="episode-title">{e.title}</span>
                  <span className="episode-state">{e.showTitle}</span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}
      {lists && (filter === 'all' || filter === 'artists') && artists.length > 0 && (
        <>
          <Shelf title={t.filters.artists} items={filter === 'all' ? artists.slice(0, PREVIEW.artists) : artists} wrap action={seeAll('artists')} />
          {filter === 'artists' && !exhausted('artists') && <LoadMore onVisible={() => void loadMore('artists')} />}
        </>
      )}
    </div>
  );
}

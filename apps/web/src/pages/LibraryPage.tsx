/**
 * @file LibraryPage.tsx
 * @description The library: playlists (with the liked songs, a "New playlist"
 *   button and, on a Musonic Server, "Import" a Spotify or Deezer playlist) then
 *   "Play by genre", albums and artists, each in a grid of the same cards as the Home.
 *   As in the app: search in the library, sort (recent, recently added,
 *   alphabetical), grid or list, and pinned entries on top.
 * @author DoodzProg
 * @version 0.4.0
 * @license CC-BY-NC-4.0
 */

import { PhoneTopRight } from '../components/DetailActions.tsx';
import { useEffect, useState, type ReactNode } from 'react';
import { TrackTable } from '../components/TrackTable.tsx';
import { downloads, offlineSupported, removeDownloads, storageKept, storageUse, vanished } from '../lib/offline.ts';
import { useOnline } from '../hooks/useOnline.ts';
import { Icon } from '@musonic/icons';
import { Artwork } from '../components/Card.tsx';
import { describe } from '../components/cardModel.ts';
import { useCardMenu } from '../components/CardMenu.tsx';
import { MenuRow, MenuShell } from '../components/MenuShell.tsx';
import { arrange, collectAlbums, collectArtists, entryOf, LIBRARY_SORTS, libraryGrid, librarySort, pinnedEntries, type Entry } from '../lib/library.ts';
import { Link, useNavigate } from 'react-router';
import type { CardItem } from '@musonic/core';
import { PageStatus } from '../components/CollectionHeader.tsx';
import { GenreGrid } from '../components/GenreGrid.tsx';
import { ImportPlaylistDialog } from '../components/ImportPlaylistDialog.tsx';
import { PodcastShelf } from '../components/PodcastShelf.tsx';
import { TextDialog } from '../components/TextDialog.tsx';
import { Shelf } from '../components/Shelf.tsx';
import { MusicNoteIcon } from '../components/icons/MusicNoteIcon.tsx';
import { PlayIcon } from '../components/icons/PlayIcon.tsx';
import { PlusIcon } from '../components/icons/PlusIcon.tsx';
import { DownloadArrowIcon } from '../components/icons/DownloadArrowIcon.tsx';
import { HeartIcon } from '../components/icons/HeartIcon.tsx';
import { useIsPhone } from '../hooks/useIsPhone.ts';
import { useApp } from '../context/AppContext.tsx';
import { TTL_LONG, TTL_SHORT, useCachedQuery } from '../hooks/useCachedQuery.ts';
import { lang, tr } from '../i18n/index.ts';
import { loadAllSongs, MY_MUSIC_KEY } from '../lib/allSongs.ts';
import { useMusonicServer } from '../lib/musonicApi.ts';
import { usePlayer } from '../player/PlayerContext.tsx';
import { keys } from '../player/usePlayItem.ts';
import { usePlaylistActions } from '../player/usePlaylistActions.ts';

const t = tr.library;
type Tab = 'playlists' | 'albums' | 'artists' | 'podcasts' | 'downloads';
const TABS: Tab[] = ['playlists', 'albums', 'artists', 'podcasts', 'downloads'];

/** "Ma Musique" card: the whole library, like the mobile app. */
function MyMusicCard() {
  const { client, cache, session } = useApp();
  const { playSongs } = usePlayer();
  const play = async () => {
    const songs = await cache.get(`${session.username}|${MY_MUSIC_KEY}`, TTL_LONG, () => loadAllSongs(client)).catch(() => []);
    if (songs.length) playSongs(songs, undefined, 'mymusic');
  };
  return (
    <div className="card">
      <Link to="/my-music" className="card-link">
        <span className="card-art"><span className="special-art"><MusicNoteIcon size={56} /></span></span>
        <span className="card-text">
          <span className="card-title">{t.myMusic}</span>
          <span className="card-sub">{t.myMusicSub}</span>
        </span>
      </Link>
      <button type="button" className="card-play" onClick={() => void play()} aria-label={`${tr.page.play} ${t.myMusic}`}>
        <PlayIcon size={18} color="currentColor" />
      </button>
    </div>
  );
}

/** Phone: the app's two tiles on top of the playlists, Liked Songs and My Music. */
function LibraryTiles({ likedCount }: { likedCount: number }) {
  return (
    <div className="lib-tiles">
      <Link to="/liked" className="lib-tile is-liked">
        <HeartIcon size={22} color="#fff" filled />
        <span className="lib-tile-text">
          <span className="lib-tile-name">{tr.nav.likedSongs}</span>
          <span className="lib-tile-sub">{tr.page.titles(likedCount)}</span>
        </span>
      </Link>
      <Link to="/my-music" className="lib-tile is-all">
        <MusicNoteIcon size={22} />
        <span className="lib-tile-text">
          <span className="lib-tile-name">{t.myMusic}</span>
          <span className="lib-tile-sub">{t.myMusicSub}</span>
        </span>
      </Link>
    </div>
  );
}

/** One entry of the list view: cover, name, kind line, pin. */
function ListRow({ item, pinned }: { item: Entry['item']; pinned: boolean }) {
  const d = describe(item);
  const { onContextMenu, menu } = useCardMenu(item);
  return (
    <li onContextMenu={onContextMenu}>
      <Link to={d.to ?? '#'} className={'lib-row' + (item.type === 'artist' ? ' is-round' : '')}>
        <Artwork item={item} size={56} />
        <span className="item-text">
          <span className="item-title">{d.title}</span>
          <span className="item-sub">
            {pinned && <span className="lib-pin" title={t.pinned}><Icon name="pin-filled" size={12} /></span>}
            {d.subtitle}
          </span>
        </span>
      </Link>
      {menu}
    </li>
  );
}

/** Search, sort and grid/list of a tab, then its entries (fixed ones first, e.g. Liked Songs). */
function Entries({ title, entries, fixed, query, after }: { title: string; entries: Entry[]; fixed?: CardItem[]; query: string; after?: ReactNode }) {
  const sort = librarySort.use();
  const grid = libraryGrid.use();
  const pinned = pinnedEntries.use();
  const shown = arrange(entries, sort, pinned, query);
  const searching = query.trim() !== '';
  const items = [...(searching ? [] : fixed ?? []), ...shown.map((e) => e.item)];
  // The search only looks in the open tab: songs are in the search page.
  const everywhere = searching && (
    <Link className="link lib-everywhere" to={`/search?q=${encodeURIComponent(query.trim())}`}>
      <Icon name="search" size={16} /> {t.searchAll(query.trim())}
    </Link>
  );
  if (searching && !items.length) {
    return (
      <>
        <p className="muted">{t.searchNoResult}</p>
        {everywhere}
      </>
    );
  }
  return (
    <>
      {grid ? (
        <Shelf title={title} items={items} wrap leading={searching || fixed === undefined ? undefined : <MyMusicCard />} />
      ) : (
        <ul className="lib-list" aria-label={title}>
          {items.map((item) => {
            const key = entryOf(item);
            return <ListRow key={key ?? describe(item).key} item={item} pinned={!!key && pinned.includes(key)} />;
          })}
        </ul>
      )}
      {searching ? everywhere : after}
    </>
  );
}

/** Search field, sort menu and grid/list switch, as the app's library header. */
function Toolbar({ query, setQuery, mode = 'all', onCloseSearch }: {
  query: string;
  setQuery: (q: string) => void;
  /**
   * `all` (computer): field, sort and grid/list. Phone, as the app: `search` is the field
   * with Cancel, above the tabs, once the top bar's search button is tapped; `sort` the
   * sort button alone (grid/list is in the top bar).
   */
  mode?: 'all' | 'search' | 'sort';
  onCloseSearch?: () => void;
}) {
  const sort = librarySort.use();
  const grid = libraryGrid.use();
  const [sortAt, setSortAt] = useState<{ x: number; y: number } | null>(null);
  function sortAndGrid() {
    return (
      <>
        <button
          type="button"
          className="lib-sort"
          aria-haspopup="menu"
          aria-label={`${t.sortTitle}, ${t.sort[sort]}`}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            setSortAt(sortAt ? null : { x: box.left, y: box.bottom + 6 });
          }}>
          <Icon name="sort" size={16} /> {t.sort[sort]}
        </button>
        {mode === 'all' && (
          <button type="button" className="icon-btn" onClick={() => libraryGrid.set(!grid)} aria-label={grid ? t.showList : t.showGrid} title={grid ? t.showList : t.showGrid}>
            <Icon name={grid ? 'list' : 'grid'} size={20} />
          </button>
        )}
        {sortAt && (
          <MenuShell x={sortAt.x} y={sortAt.y} label={t.sortTitle} onClose={() => setSortAt(null)}>
            {LIBRARY_SORTS.map((s) => (
              <MenuRow key={s} onClick={() => { librarySort.set(s); setSortAt(null); }}>
                <span className={s === sort ? 'is-accent-text' : undefined}>{t.sort[s]}</span>
              </MenuRow>
            ))}
          </MenuShell>
        )}
      </>
    );
  }
  return (
    <div className="lib-tools">
      {mode !== 'sort' && (
        <label className="lib-search">
          <Icon name="search" size={18} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.search} aria-label={t.search} autoFocus={mode === 'search'} />
        </label>
      )}
      {mode === 'search' && (
        <button type="button" className="lib-cancel" onClick={onCloseSearch}>{tr.common.cancel}</button>
      )}
      {mode !== 'search' && sortAndGrid()}
    </div>
  );
}

function Playlists({ query, phone, onCreate }: { query: string; phone?: boolean; onCreate?: () => void }) {
  const { client } = useApp();
  const playlists = useCachedQuery(keys.playlists, TTL_SHORT, () => client.getPlaylists());
  const starred = useCachedQuery(keys.starred, TTL_SHORT, () => client.getStarred());
  if (playlists.status !== 'ready') return <PageStatus status={playlists.status} />;
  const fixed: CardItem[] = [{ type: 'liked', count: starred.status === 'ready' ? starred.data.song.length : 0 }];
  const entries = playlists.data.map((playlist): Entry => ({ key: `playlist:${playlist.id}`, name: playlist.name, item: { type: 'playlist', playlist } }));
  if (!phone) return <Entries title={t.tabs.playlists} entries={entries} fixed={fixed} query={query} after={<GenreGrid />} />;
  // Phone, as the app: Liked Songs and My Music are tiles above (LibraryPage); the playlists, or how to make one.
  const searching = query.trim() !== '';
  return (
    <>
      {entries.length > 0 || searching ? (
        <Entries title={t.tabs.playlists} entries={entries} query={query} after={<GenreGrid />} />
      ) : (
        <>
          <div className="lib-empty">
            <span className="lib-empty-title">{t.noPlaylists}</span>
            <span className="muted">{t.noPlaylistsHint}</span>
            {onCreate && <button type="button" className="btn-tinted" onClick={onCreate}>{t.newPlaylist}</button>}
          </div>
          <GenreGrid />
        </>
      )}
    </>
  );
}

/**
 * Albums and artists of the library, as the app: the ones added to it ("Add to library"),
 * then those of liked songs. The whole server stays one click away in "My Music".
 */
function Albums({ query }: { query: string }) {
  const { client } = useApp();
  const starred = useCachedQuery(keys.starred, TTL_SHORT, () => client.getStarred());
  if (starred.status !== 'ready') return <PageStatus status={starred.status} />;
  const albums = collectAlbums(starred.data.album, starred.data.song);
  if (!albums.length) return <p className="muted">{t.emptyAlbums}</p>;
  const entries = albums.map((album): Entry => ({ key: `album:${album.id}`, name: album.name, artist: album.artist, item: { type: 'album', album } }));
  return <Entries title={t.tabs.albums} entries={entries} query={query} />;
}

function Artists({ query }: { query: string }) {
  const { client } = useApp();
  const starred = useCachedQuery(keys.starred, TTL_SHORT, () => client.getStarred());
  if (starred.status !== 'ready') return <PageStatus status={starred.status} />;
  const artists = collectArtists(starred.data.artist, starred.data.album, starred.data.song);
  if (!artists.length) return <p className="muted">{t.emptyArtists}</p>;
  const entries = artists.map((artist): Entry => ({ key: `artist:${artist.id}`, name: artist.name, item: { type: 'artist', artist } }));
  return <Entries title={t.tabs.artists} entries={entries} query={query} />;
}

/** Shows the account follows (Musonic Server), with the newest episodes on top. */
function Podcasts() {
  const { client } = useApp();
  const shows = useCachedQuery('podcasts', TTL_SHORT, () => client.getPodcasts());
  if (shows.status !== 'ready') return <PageStatus status={shows.status} />;
  if (!shows.data.length) return <p className="muted">{tr.podcasts.none}</p>;
  return (
    <PodcastShelf
      title={t.tabs.podcasts}
      shows={shows.data.map((s) => ({ id: s.id, title: s.title, subtitle: s.author, coverArt: s.coverArt }))}
    />
  );
}

/** "3 Mo", "10,7 Go" (French) or "3 MB", "10.7 GB", in the page's language. */
function megabytes(bytes: number): string {
  const big = bytes >= 1e9;
  return new Intl.NumberFormat(lang, { style: 'unit', unit: big ? 'gigabyte' : 'megabyte', maximumFractionDigits: big ? 1 : 0 }).format(big ? bytes / 1e9 : bytes / 1e6);
}

/** Songs kept in this browser, as the app's Downloads tab. */
function Downloads() {
  const songs = downloads.use();
  const [space, setSpace] = useState<string | null>(null);
  const [kept, setKept] = useState<boolean | null>(null);
  const cleared = vanished.use();
  useEffect(() => {
    void storageUse().then((u) => u && setSpace(tr.offline.space(megabytes(u.used), megabytes(u.quota))));
    void storageKept().then(setKept);
  }, [songs.length]);
  if (!offlineSupported) return <p className="muted">{tr.offline.unsupported}</p>;
  const clearedNote = cleared > 0 && <p className="muted downloads-note">{tr.offline.cleared(cleared)}</p>;
  if (!songs.length)
    return (
      <>
        {clearedNote}
        <p className="muted">{tr.offline.empty}</p>
      </>
    );
  return (
    <>
      {clearedNote}
      {kept === false && <p className="muted downloads-note">{tr.offline.notKept}</p>}
      <div className="downloads-head">
        <span className="muted">{[tr.page.titles(songs.length), space].filter(Boolean).join(' · ')}</span>
        <button
          type="button"
          className="btn-quiet is-destructive"
          onClick={() => window.confirm(tr.offline.confirmRemoveAll) && void removeDownloads(songs.map((s) => s.id))}>
          {tr.offline.removeAll}
        </button>
      </div>
      <TrackTable songs={songs} sourceId="downloads" label={tr.offline.tab} />
    </>
  );
}

export function LibraryPage() {
  const online = useOnline();
  // Without a network, the library opens on what can still play.
  const [tab, setTab] = useState<Tab>(() => (navigator.onLine ? 'playlists' : 'downloads'));
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [query, setQuery] = useState('');
  const { session, client } = useApp();
  const musonic = useMusonicServer(session);
  const navigate = useNavigate();
  const { create } = usePlaylistActions();
  const phone = useIsPhone();
  const grid = libraryGrid.use();
  const [searchOpen, setSearchOpen] = useState(false);
  const [addAt, setAddAt] = useState<{ x: number; y: number } | null>(null);
  const starred = useCachedQuery(keys.starred, TTL_SHORT, () => client.getStarred());
  const likedCount = starred.status === 'ready' ? starred.data.song.length : 0;
  const closeSearch = () => {
    setSearchOpen(false);
    setQuery('');
  };

  async function newPlaylist(name: string) {
    setCreating(false);
    const created = await create(name);
    if (created) navigate(`/playlist/${created.id}`);
    else window.alert(t.failed);
  }

  return (
    <div className="page">
      <div className="page-title-row">
        <h1 className="page-title">{t.title}</h1>
        {phone ? (
          // As the app: search, grid or list, and new playlist, round buttons in the top bar.
          <PhoneTopRight>
            <button type="button" className="glass-round-btn is-small" onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))} aria-label={t.search} title={t.search}>
              <Icon name="search" size={18} />
            </button>
            <button type="button" className="glass-round-btn is-small" onClick={() => libraryGrid.set(!grid)} aria-label={grid ? t.showList : t.showGrid} title={grid ? t.showList : t.showGrid}>
              <Icon name={grid ? 'list' : 'grid'} size={18} />
            </button>
            {online && (
              <button
                type="button"
                className="glass-round-btn is-small is-accent"
                aria-label={t.newPlaylist}
                title={t.newPlaylist}
                onClick={(e) => {
                  if (!musonic) return setCreating(true);
                  const box = e.currentTarget.getBoundingClientRect();
                  setAddAt(addAt ? null : { x: box.right - 220, y: box.bottom + 6 });
                }}>
                <PlusIcon size={18} />
              </button>
            )}
          </PhoneTopRight>
        ) : (
        <div className="page-title-actions">
          {musonic && (
            <button type="button" className="btn-tinted" onClick={() => setImporting(true)}>
              <DownloadArrowIcon size={18} /> {tr.importPlaylist.open}
            </button>
          )}
          <button type="button" className="btn-tinted" onClick={() => setCreating(true)}>
            <PlusIcon size={18} /> {t.newPlaylist}
          </button>
        </div>
        )}
      </div>
      {addAt && (
        <MenuShell x={addAt.x} y={addAt.y} label={t.newPlaylist} onClose={() => setAddAt(null)}>
          <MenuRow onClick={() => { setAddAt(null); setCreating(true); }}>{t.newPlaylist}</MenuRow>
          <MenuRow onClick={() => { setAddAt(null); setImporting(true); }}>{tr.importPlaylist.open}</MenuRow>
        </MenuShell>
      )}
      {phone && searchOpen && tab !== 'podcasts' && tab !== 'downloads' && (
        <Toolbar query={query} setQuery={setQuery} mode="search" onCloseSearch={closeSearch} />
      )}
      <nav aria-label={t.title} className="chips">
        {TABS.filter((tb) => tb !== 'podcasts' || musonic).map((tb) => (
          <button key={tb} type="button" className={'chip' + (tb === tab ? ' is-on' : '')} aria-pressed={tb === tab} onClick={() => setTab(tb)}>
            {tb === 'downloads' ? tr.offline.tab : t.tabs[tb]}
          </button>
        ))}
      </nav>
      {!online && <p className="offline-note">{tr.offline.offlineBanner}</p>}
      {tab === 'downloads' && <Downloads />}
      {phone && tab === 'playlists' && !query.trim() && <LibraryTiles likedCount={likedCount} />}
      {tab !== 'podcasts' && tab !== 'downloads' && <Toolbar query={query} setQuery={setQuery} mode={phone ? 'sort' : 'all'} />}
      {tab === 'playlists' && <Playlists query={query} phone={phone} onCreate={() => setCreating(true)} />}
      {tab === 'albums' && <Albums query={query} />}
      {tab === 'artists' && <Artists query={query} />}
      {tab === 'podcasts' && <Podcasts />}
      {importing && <ImportPlaylistDialog onClose={() => setImporting(false)} />}
      {creating && (
        <TextDialog
          title={t.newPlaylist}
          label={t.newPlaylistLabel}
          initial={t.newPlaylistDefault}
          confirm={tr.common.create}
          onConfirm={newPlaylist}
          onClose={() => setCreating(false)}
        />
      )}
    </div>
  );
}

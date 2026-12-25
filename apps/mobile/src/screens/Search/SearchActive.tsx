/**
 * @file SearchActive.tsx
 * @description Live search screen (Design v2, R5.2). Search field with
 *   Cancel, filters (All, Songs, Artists, Albums, Podcasts), then the best
 *   result and its first songs, "With <artist>" (essentials, radio), the
 *   albums and artists as shelves and more songs, loaded as the list scrolls, on the shared
 *   `TrackRow` (like, add to a playlist, download, long press = track menu).
 *   With an empty field, the recent searches. Subsonic results are immediate;
 *   Deezer artist images are enriched asynchronously using a generation
 *   counter to prevent race conditions. Tapped results play alone, then
 *   autoplay (playback engine, ADR-009 A8).
 * @author DoodzProg
 * @version 2.5.0
 * @license CC-BY-NC-4.0
 */
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {BackHandler, FlatList, Keyboard, Pressable, ScrollView, StatusBar, StyleSheet, TextInput, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useNavigation} from '@react-navigation/native';
import {useActiveTrack, usePlaybackState, isPlayingState} from '../../services/player';
import Text from '../../components/ui/Text';
import SearchField from '../../components/ui/SearchField';
import Chip from '../../components/ui/Chip';
import TrackRow, {downloadStateOf} from '../../components/ui/TrackRow';
import CollectionRow from '../../components/ui/CollectionRow';
import ArtistAvatar from '../../components/ui/ArtistAvatar';
import Cover from '../../components/ui/Cover';
import Badge from '../../components/ui/Badge';
import EmptyState from '../../components/ui/EmptyState';
import {SkeletonList, SkeletonTrackRow} from '../../components/ui/Skeleton';
import PodcastResults from './PodcastResults';
import SectionHeader from '../../components/ui/SectionHeader';
import {AlbumCard, ArtistBubble, HomeShelf} from '../../components/home/HomeCards';
import SongOptionsSheet from '../../components/SongOptionsSheet';
import AddToPlaylistSheet from '../../components/AddToPlaylistSheet';
import {showToast} from '../../components/Toast';
import {ClockIcon} from '../../components/icons';
import {search, searchMoreSongs, getDeezerArtistImageCached, getServerTopSongs} from '../../api/endpoints/search';
import {getDeezerArtistId, getDeezerArtistTopTracks, type DeezerTrack} from '../../api/deezer';
import {startRadio} from '../../services/playback/startRadio';
import {mergePopular} from '../ArtistDetail/artistModel';
import {toast} from '../../components/ui/Toast';
import {getStreamUrl, getCoverArtUrl} from '../../api/client';
import {playFromList, addSongToQueue} from '../../services/playback/launchers';
import {usePlayerStore} from '../../store/playerStore';
import {useDownloadStore} from '../../store/downloadStore';
import {useSettingsStore} from '../../store/settingsStore';
import {useSearchHistoryStore, type HistoryItem} from '../../store/searchHistoryStore';
import {songToTrack} from '../../utils/songToTrack';
import {useLandscapeSidebarPadding} from '../../hooks/useLandscapeSidebarPadding';
import {useDockInset} from '../../navigation/dockLayout';
import {colors, radii, spacing} from '../../theme';
import {useT, getT} from '../../i18n';
import {useIsMusonicServer} from '../../hooks/useIsMusonicServer';
import type {SubsonicSong} from '../../api/types';
import {appendSongs, bestResult, isOnline, sameName, withoutBest, TOP_SONGS, type BestResult, type SearchFilter, type SearchResults} from './searchModel';
import {useDownloadStatuses} from '../../hooks/useDownloadStatuses';

const EMPTY: SearchResults = {artists: [], albums: [], songs: []};
/** Songs a "the essentials" card plays: the artist's online ranking. */
const ESSENTIALS = 100;
/** Longest wait for the best artist's online ranking before showing the songs found. */
const RANKING_WAIT_MS = 1500;
/** Hits asked with the search: enough for the rows under the best result. */
const EARLY_TOP = 10;
/** How much longer than the search the results wait for those hits. */
const EARLY_WAIT_MS = 200;
const BEST_IMAGE = 88;

export default function SearchActive() {
  const t = useT();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();

  // The first Back only closes the keyboard: it used to close it and leave the search too,
  // losing what was typed.
  useEffect(() => {
    let keyboardOpen = false;
    const shown = Keyboard.addListener('keyboardDidShow', () => {
      keyboardOpen = true;
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      keyboardOpen = false;
    });
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!keyboardOpen) return false;
      Keyboard.dismiss();
      return true;
    });
    return () => {
      shown.remove();
      hidden.remove();
      back.remove();
    };
  }, []);
  const dockInset = useDockInset();
  const landscapePadding = useLandscapeSidebarPadding();
  const isFullscreenMode = useSettingsStore(s => s.isFullscreenMode);
  const inputRef = useRef<TextInput>(null);

  const likedSongIds = usePlayerStore(s => s.likedSongIds);
  const overrides = usePlayerStore(s => s.localLikeOverrides);
  const toggleLike = usePlayerStore(s => s.toggleLike);
  const downloads = useDownloadStore(s => s.downloads);
  const activeDownloads = useDownloadStatuses();
  const active = useActiveTrack();
  const {state} = usePlaybackState();

  const [query, setQuery] = useState('');
  const [chosenFilter, setFilter] = useState<SearchFilter>('all');
  // Podcasts are Musonic Server's: other servers get no Podcasts filter.
  const musonic = useIsMusonicServer();
  const filter: SearchFilter = !musonic && chosenFilter === 'podcasts' ? 'all' : chosenFilter;
  const isOfflineMode = useSettingsStore(s => s.isOfflineMode);
  // More songs load as the list scrolls; false once the server has no more.
  const [moreSongs, setMoreSongs] = useState(true);
  const loadingMore = useRef(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SearchResults>(EMPTY);
  const [artistImages, setArtistImages] = useState<Map<string, string>>(new Map());
  const [menuSong, setMenuSong] = useState<SubsonicSong | null>(null);
  const [addTo, setAddTo] = useState<SubsonicSong | null>(null);
  const genRef = useRef(0);
  // The hits of the artist named as typed, asked at the same time as the search (Musonic
  // Server, ADR-036 B): the best result is that artist most of the time, and its rows are then
  // drawn with the results (one render of the page instead of two, a second apart on an A05s).
  const [earlyTop, setEarlyTop] = useState<{query: string; songs: SubsonicSong[]} | null>(null);
  // Search request failed (not the same as no results); `attempt` re-runs it.
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = () => setAttempt(a => a + 1);

  const history = useSearchHistoryStore(s => s.history);
  const addItem = useSearchHistoryStore(s => s.addItem);
  const clearHistory = useSearchHistoryStore(s => s.clearHistory);

  useEffect(() => {
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 100);
    return () => clearTimeout(focusTimer);
  }, []);

  useEffect(() => {
    genRef.current += 1;
    const myGen = genRef.current;
    if (!query.trim()) {
      setResults(EMPTY);
      setArtistImages(new Map());
      setLoading(false);
      return;
    }
    setLoading(true);
    setFailed(false);
    const debounce = setTimeout(async () => {
      try {
        // Podcasts beside the music (the « All » results); their failure hides only them.
        const early = musonic && !isOfflineMode ? getServerTopSongs(query.trim(), EARLY_TOP) : null;
        const data = await search(query);
        // A little longer for them: usually there already (both are asked at once).
        const top = early ? await Promise.race([early, new Promise<null>(done => setTimeout(() => done(null), EARLY_WAIT_MS))]) : null;
        if (genRef.current !== myGen) return;
        setResults({artists: data.artists, albums: data.albums, songs: data.songs});
        setEarlyTop(top?.songs.length ? {query, songs: top.songs} : null);
        setMoreSongs(data.songs.length > 0);
        setArtistImages(new Map());
        setLoading(false);
        // Deezer photos for the artists without one on the server: five at a time, and one
        // state update per batch (one per photo re-rendered the whole results page each time).
        const missing = data.artists.filter(a => !a.artistImageUrl);
        for (let i = 0; i < missing.length; i += 5) {
          const batch = missing.slice(i, i + 5);
          const urls = await Promise.all(batch.map(a => getDeezerArtistImageCached(a.name)));
          if (genRef.current !== myGen) break;
          const found = batch.flatMap((a, j) => (urls[j] ? [[a.id, urls[j]] as const] : []));
          if (found.length) setArtistImages(prev => new Map([...prev, ...found]));
        }
      } catch {
        if (genRef.current !== myGen) return;
        setResults(EMPTY);
        setFailed(true);
        setLoading(false);
      }
    }, 250);
    return () => clearTimeout(debounce);
  }, [query, attempt, musonic, isOfflineMode]);

  const best = useMemo(() => bestResult(results, query), [results, query]);
  // "Songs" lists them all; "All" shows the best result on its own above the rest.
  const rest = useMemo(() => (filter === 'songs' ? results : withoutBest(results, best)), [results, best, filter]);

  // The best artist's online ranking: its first songs come right under it (as streaming
  // services show an artist's hits), played from the library copies the search found.
  const bestArtist = best?.type === 'artist' ? best.artist : null;
  // `songs`: the hits as Musonic Server ranked them; else `tracks`, the online ranking asked from
  // the phone, matched here with the songs found.
  const [ranking, setRanking] = useState<{artist: string; tracks: DeezerTrack[]; songs?: SubsonicSong[]} | null>(null);
  const early = bestArtist && !isOfflineMode && earlyTop && sameName(earlyTop.query, bestArtist.name) ? earlyTop.songs : null;
  useEffect(() => {
    if (!bestArtist || isOfflineMode) return;
    let cancelled = false;
    if (early) {
      // Shown already; the essentials (« Play ») are the same ranking further: rows do not move.
      getServerTopSongs(bestArtist.name, ESSENTIALS).then(full => {
        if (!cancelled && full?.songs.length) setRanking({artist: bestArtist.id, tracks: [], songs: full.songs});
      });
      return () => { cancelled = true; };
    }
    // A slow answer must not hold the songs back: past RANKING_WAIT_MS the songs found show,
    // and a later ranking is dropped (it would move them under the finger).
    const giveUp = setTimeout(() => {
      if (cancelled) return;
      cancelled = true;
      setRanking({artist: bestArtist.id, tracks: []});
    }, RANKING_WAIT_MS);
    (async () => {
      // Musonic Server ranks them itself (one request, the phone never asks the online catalog).
      const fromServer = musonic ? await getServerTopSongs(bestArtist.name, ESSENTIALS) : null;
      if (fromServer) {
        if (cancelled) return;
        cancelled = true;
        clearTimeout(giveUp);
        setRanking({artist: bestArtist.id, tracks: [], songs: fromServer.songs});
        return;
      }
      const deezerId = await getDeezerArtistId(bestArtist.name).catch(() => null);
      const top = deezerId ? await getDeezerArtistTopTracks(deezerId, ESSENTIALS).catch(() => []) : [];
      if (cancelled) return;
      cancelled = true;
      clearTimeout(giveUp);
      setRanking({artist: bestArtist.id, tracks: top});
    })();
    return () => { cancelled = true; clearTimeout(giveUp); };
  }, [bestArtist, isOfflineMode, musonic, early]);
  // Online, the best artist's ranking is asked for: until it answers (or fails), its rows wait.
  const rankingPending = filter === 'all' && !!bestArtist && !isOfflineMode && ranking?.artist !== bestArtist.id && !early;
  const hits = useMemo(
    () => {
      if (filter !== 'all' || !bestArtist) return [];
      if (ranking?.artist === bestArtist.id) return ranking.songs ?? mergePopular(ranking.tracks, results.songs).map(p => p.song);
      return early ?? [];
    },
    [filter, bestArtist, ranking, results.songs, early],
  );
  // In "All": the artist's hits (else the first songs found), then the other songs.
  const head = filter === 'all' ? Math.min(TOP_SONGS, hits.length || rest.songs.length) : 0;
  const shownSongs = useMemo(() => {
    const top = (hits.length ? hits : rest.songs).slice(0, head);
    const ids = new Set(top.map(s => String(s.id)));
    return [...top, ...rest.songs.filter(s => !ids.has(String(s.id)))];
  }, [hits, rest.songs, head]);
  const tracks = useMemo(() => shownSongs.map(songToTrack), [shownSongs]);

  // The next songs of the search, when the list nears its end.
  const loadMore = useCallback(async () => {
    const q = query.trim();
    if (!q || !moreSongs || loadingMore.current || (filter !== 'all' && filter !== 'songs')) return;
    loadingMore.current = true;
    const myGen = genRef.current;
    const more = await searchMoreSongs(q, results.songs.length).catch(() => []);
    loadingMore.current = false;
    if (genRef.current !== myGen) return;
    const songs = appendSongs(results.songs, more);
    if (songs.length === results.songs.length) setMoreSongs(false);
    else setResults(r => ({...r, songs}));
  }, [query, moreSongs, filter, results.songs]);

  const imageOf = useCallback(
    (a: {id: string; artistImageUrl?: string}) => a.artistImageUrl ?? artistImages.get(a.id),
    [artistImages],
  );

  const openArtist = useCallback((id: string, name: string, imageUrl?: string) => {
    addItem({type: 'artist', id, name, imageUrl});
    navigation.push('ArtistDetail', {artistId: id, artistName: name});
  }, [addItem, navigation]);

  const openAlbum = useCallback((id: string, name: string, artist: string) => {
    addItem({type: 'album', id, name, artist});
    navigation.push('AlbumDetail', {albumId: id});
  }, [addItem, navigation]);

  const rememberSong = useCallback((song: SubsonicSong) => {
    addItem({type: 'song', id: String(song.id), title: song.title, artist: song.artist, duration: song.duration, coverArt: song.coverArt});
  }, [addItem]);

  const selectHistory = useCallback((item: HistoryItem) => {
    switch (item.type) {
      case 'text':
        addItem(item);
        setQuery(item.query);
        inputRef.current?.blur();
        break;
      case 'artist':
        openArtist(item.id, item.name, item.imageUrl);
        break;
      case 'album':
        openAlbum(item.id, item.name, item.artist);
        break;
      case 'song':
        addItem(item);
        playFromList({type: 'search'}, [{
          id: item.id,
          title: item.title,
          artist: item.artist,
          album: '',
          duration: item.duration ?? 0,
          coverArt: item.coverArt,
          streamUrl: getStreamUrl(item.id),
          url: getStreamUrl(item.id),
          artwork: getCoverArtUrl(item.coverArt || item.id, 300),
        }], 0);
        break;
    }
  }, [addItem, openArtist, openAlbum]);

  const submit = useCallback(() => {
    const q = query.trim();
    if (q) addItem({type: 'text', query: q});
  }, [query, addItem]);

  const songRow = useCallback((item: SubsonicSong, index: number) => {
    const id = String(item.id);
    const isCurrent = active?.id != null && String(active.id) === id;
    return (
      <TrackRow
        title={item.title}
        subtitle={item.artist}
        coverId={item.coverArt}
        badges={isOnline(id) ? ['online'] : undefined}
        playback={isCurrent ? (isPlayingState(state) ? 'playing' : 'current') : 'idle'}
        liked={overrides[id] ?? likedSongIds.has(id)}
        download={downloadStateOf(id, downloads, activeDownloads)}
        onPress={() => {
          rememberSong(item);
          // A8: a search result plays alone, autoplay follows.
          playFromList({type: 'search'}, tracks, index);
        }}
        onLongPress={() => setMenuSong(item)}
        onToggleLike={() => toggleLike(id, item.title, item.artist)}
        onAddToPlaylist={() => setAddTo(item)}
        onDownload={() => useDownloadStore.getState().enqueueTrack(item)}
        onAddToQueue={() => addSongToQueue(item)}
      />
    );
  }, [active?.id, state, overrides, likedSongIds, downloads, activeDownloads, tracks, toggleLike, rememberSong]);
  // In "All", the first songs are under the best result: the list holds the others.
  const renderSong = useCallback(({item, index}: {item: SubsonicSong; index: number}) => songRow(item, index + head), [songRow, head]);
  const listSongs = useMemo(() => shownSongs.slice(head), [shownSongs, head]);

  // "With <artist>": the artist's essentials (its online ranking) and its radio, as streaming
  // services show them under an artist.
  const playEssentials = useCallback(() => {
    if (!bestArtist) return;
    const songs = hits.map(songToTrack);
    if (songs.length) playFromList({type: 'artist', id: bestArtist.id, name: bestArtist.name}, songs, 0);
    else toast.error(getT().songOptions.radioEmpty);
  }, [bestArtist, hits]);
  const playArtistRadio = useCallback(async () => {
    if (!bestArtist) return;
    toast.show(getT().songOptions.radioStarting);
    const ok = await startRadio(bestArtist.id, bestArtist.name).catch(() => false);
    if (!ok) toast.error(getT().songOptions.radioEmpty);
  }, [bestArtist]);

  const bestCard = best ? (
    <BestCard
      best={best}
      imageUrl={best.type === 'artist' ? imageOf(best.artist) : undefined}
      onPress={() => {
        if (best.type === 'artist') openArtist(best.artist.id, best.artist.name, imageOf(best.artist));
        else if (best.type === 'album') openAlbum(best.album.id, best.album.name, best.album.artist);
        else {
          rememberSong(best.song);
          playFromList({type: 'search'}, [songToTrack(best.song)], 0);
        }
      }}
      onLongPress={best.type === 'song' ? () => setMenuSong(best.song) : undefined}
    />
  ) : null;

  const artistShelf = (
    <HomeShelf
      title={t.search.sections.artists}
      data={rest.artists}
      keyOf={a => `ar-${a.id}`}
      gap={16}
      renderItem={a => (
        <ArtistBubble name={a.name} coverId={a.coverArt} imageUrl={imageOf(a)} onPress={() => openArtist(a.id, a.name, imageOf(a))} />
      )}
    />
  );
  const albumShelf = (
    <HomeShelf
      title={t.search.sections.albums}
      data={rest.albums}
      keyOf={a => `al-${a.id}`}
      renderItem={a => (
        <AlbumCard name={a.name} subtitle={a.artist} coverId={a.coverArt} onPress={() => openAlbum(a.id, a.name, a.artist)} />
      )}
    />
  );
  const withArtist = bestArtist && !isOfflineMode ? (
    <HomeShelf
      title={t.search.withArtist(bestArtist.name)}
      data={['essentials', 'radio'] as const}
      keyOf={k => k}
      renderItem={k => (
        <AlbumCard
          name={k === 'radio' ? t.search.artistRadio(bestArtist.name) : t.search.essentials(bestArtist.name)}
          subtitle={k === 'radio' ? t.search.artistRadioHint : t.search.essentialsHint}
          coverUrl={imageOf(bestArtist)}
          coverId={bestArtist.coverArt}
          onPress={k === 'radio' ? playArtistRadio : playEssentials}
        />
      )}
    />
  ) : null;

  const resultsHeader = filter === 'all' ? (
    <View>
      {bestCard ? (
        <View style={styles.bestBlock}>
          <View style={styles.sectionTitle}><SectionHeader title={t.search.bestResult} /></View>
          {bestCard}
        </View>
      ) : null}
      {rankingPending
        // The artist's hits are on their way: their place is kept, so the list does not jump when they come.
        ? Array.from({length: TOP_SONGS}, (_, i) => <SkeletonTrackRow key={`top-wait-${i}`} />)
        : shownSongs.slice(0, head).map((s, i) => <React.Fragment key={`top-${s.id}`}>{songRow(s, i)}</React.Fragment>)}
      <View style={styles.shelves}>
        {withArtist}
        {albumShelf}
        {artistShelf}
      </View>
      {listSongs.length > 0 ? <View style={styles.sectionTitle}><SectionHeader title={t.search.moreSongs} /></View> : null}
    </View>
  ) : null;

  const typing = query.trim().length > 0;
  const shownBefore = results.artists.length + results.albums.length + results.songs.length > 0;
  const nothing = !loading && typing && !best;

  const historyList = history.length > 0 ? (
    <View>
      <View style={styles.historyHeader}>
        <Text variant="headline">{t.search.history.title}</Text>
        <Pressable onPress={clearHistory} hitSlop={10} accessibilityRole="button">
          <Text variant="subhead" style={styles.clear}>{t.search.history.clear}</Text>
        </Pressable>
      </View>
      {history.map((item, i) => (
        <HistoryRow key={`${item.type}-${i}`} item={item} onPress={() => selectHistory(item)} />
      ))}
    </View>
  ) : null;

  return (
    <View style={[styles.root, landscapePadding, {paddingTop: insets.top}]}>
      <StatusBar barStyle="light-content" backgroundColor={colors.background} hidden={isFullscreenMode} />

      <View style={styles.searchRow}>
        <View style={styles.searchField}>
          <SearchField
            ref={inputRef}
            value={query}
            onChangeText={setQuery}
            placeholder={t.search.placeholder}
            onSubmitEditing={submit}
            autoCorrect={false}
            autoCapitalize="none"
          />
        </View>
        <Pressable onPress={() => navigation.goBack()} hitSlop={8} accessibilityRole="button">
          <Text variant="body" style={styles.cancel}>{t.library.searchCancel}</Text>
        </Pressable>
      </View>

      {typing ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.chips} style={styles.chipsBar}>
          {(['all', 'songs', 'artists', 'albums', ...(musonic ? ['podcasts' as const] : [])] as SearchFilter[]).map(f => (
            <Chip key={f} label={t.search.filters[f]} selected={filter === f} onPress={() => setFilter(f)} />
          ))}
        </ScrollView>
      ) : null}

      {typing && filter === 'podcasts' ? (
        <PodcastResults query={query} bottomInset={dockInset} />
      ) : !typing ? (
        <FlatList
          data={[]}
          renderItem={null}
          ListHeaderComponent={historyList}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{paddingBottom: dockInset + spacing.m}}
        />
      ) : loading && !shownBefore ? (
        // Results of the previous letters stay on screen while the next ones load (ADR-036 A).
        <SkeletonList />
      ) : failed ? (
        <EmptyState title={t.common.loadError} message={t.common.loadErrorMessage} action={{label: t.common.retry, onPress: retry}} />
      ) : nothing ? (
        <EmptyState title={t.search.noResults(query.trim())} message={t.search.noResultsHint} />
      ) : filter === 'artists' || filter === 'albums' ? (
        <FlatList<any>
          data={filter === 'artists' ? results.artists : results.albums}
          keyExtractor={a => String(a.id)}
          renderItem={({item}) => filter === 'artists' ? (
            <CollectionRow kind="artist" name={item.name} coverUrl={imageOf(item)} coverId={item.coverArt}
              badges={isOnline(item.id) ? ['online'] : undefined}
              onPress={() => openArtist(item.id, item.name, imageOf(item))} />
          ) : (
            <CollectionRow kind="album" name={item.name} subtitle={item.artist} coverId={item.coverArt}
              badges={isOnline(item.id) ? ['online'] : undefined}
              onPress={() => openAlbum(item.id, item.name, item.artist)} />
          )}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{paddingBottom: dockInset + spacing.m}}
        />
      ) : (
        <FlatList
          data={listSongs}
          renderItem={renderSong}
          keyExtractor={s => String(s.id)}
          ListHeaderComponent={resultsHeader}
          onEndReached={loadMore}
          onEndReachedThreshold={0.6}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          // Up to 80 songs come back: build the visible rows and a few screens around them,
          // not all 80 rows with their buttons (most of the views of the results page).
          initialNumToRender={10}
          maxToRenderPerBatch={8}
          windowSize={7}
          contentContainerStyle={{paddingBottom: dockInset + spacing.m}}
        />
      )}

      <AddToPlaylistSheet
        visible={!!addTo}
        onClose={() => setAddTo(null)}
        trackId={addTo ? String(addTo.id) : undefined}
        trackTitle={addTo?.title}
        onToast={showToast}
      />
      <SongOptionsSheet
        visible={!!menuSong}
        onClose={() => setMenuSong(null)}
        track={menuSong}
        onToast={showToast}
        onNavigateAlbum={albumId => {
          setMenuSong(null);
          navigation.push('AlbumDetail', {albumId});
        }}
        onNavigateArtist={(artistId, artistName) => {
          setMenuSong(null);
          navigation.push('ArtistDetail', {artistId, artistName});
        }}
      />
    </View>
  );
}

/** The best result: a large row on a card, with its type. */
function BestCard({best, imageUrl, onPress, onLongPress}: {
  best: BestResult;
  imageUrl?: string;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  const t = useT();
  const name = best.type === 'artist' ? best.artist.name : best.type === 'album' ? best.album.name : best.song.title;
  const id = best.type === 'artist' ? best.artist.id : best.type === 'album' ? best.album.id : String(best.song.id);
  const subtitle = best.type === 'artist'
    ? t.search.artistType
    : best.type === 'album'
      ? [t.search.albumType, best.album.artist].filter(Boolean).join(' · ')
      : [t.search.trackType, best.song.artist].filter(Boolean).join(' · ');
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      android_ripple={{color: colors.fill}}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${subtitle}`}
      style={styles.best}>
      {best.type === 'artist' ? (
        <ArtistAvatar name={name} id={best.artist.coverArt} imageUrl={imageUrl} size={BEST_IMAGE} />
      ) : (
        <Cover id={best.type === 'album' ? best.album.coverArt : best.song.coverArt} size="tile" />
      )}
      <View style={styles.bestText}>
        <Text variant="title3" numberOfLines={2} style={styles.bestName}>{name}</Text>
        <View style={styles.bestMeta}>
          {isOnline(id) ? <Badge kind="online" size="small" /> : null}
          <Text variant="footnote" color="textSecondary" numberOfLines={1} style={styles.shrink}>{subtitle}</Text>
        </View>
      </View>
    </Pressable>
  );
}

/** A recent search: a past query (clock) or an artist, album or song. */
function HistoryRow({item, onPress}: {item: HistoryItem; onPress: () => void}) {
  const t = useT();
  if (item.type === 'text') {
    return (
      <Pressable onPress={onPress} android_ripple={{color: colors.fill}} accessibilityRole="button" accessibilityLabel={item.query} style={styles.textRow}>
        <View style={styles.clock}><ClockIcon size={18} color={colors.textSecondary} /></View>
        <Text variant="callout" numberOfLines={1} style={styles.shrink}>{item.query}</Text>
      </Pressable>
    );
  }
  if (item.type === 'artist') {
    return <CollectionRow kind="artist" name={item.name} subtitle={t.search.artistType} coverUrl={item.imageUrl} onPress={onPress} />;
  }
  if (item.type === 'album') {
    return <CollectionRow kind="album" name={item.name} subtitle={[t.search.albumType, item.artist].filter(Boolean).join(' · ')} coverId={item.id} onPress={onPress} />;
  }
  return <CollectionRow kind="album" name={item.title} subtitle={[t.search.trackType, item.artist].filter(Boolean).join(' · ')} coverId={item.coverArt || item.id} onPress={onPress} />;
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.background},
  searchRow: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: spacing.gutter, paddingTop: spacing.s, paddingBottom: 12},
  searchField: {flex: 1},
  cancel: {color: colors.accent},
  chipsBar: {flexGrow: 0},
  chips: {gap: 8, paddingHorizontal: spacing.gutter, paddingBottom: 12},
  shelves: {paddingTop: spacing.l},
  sectionTitle: {paddingHorizontal: spacing.gutter, paddingBottom: spacing.s},
  bestBlock: {paddingTop: spacing.s, paddingBottom: spacing.m},
  best: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.m,
    marginHorizontal: spacing.gutter,
    padding: 12,
    borderRadius: radii.button,
    backgroundColor: colors.surface1,
    overflow: 'hidden',
  },
  bestText: {flex: 1, minWidth: 0, gap: 4},
  bestName: {fontWeight: '700'},
  bestMeta: {flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2},
  shrink: {flexShrink: 1},
  historyHeader: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.gutter, paddingTop: spacing.s, paddingBottom: spacing.s},
  clear: {color: colors.accent},
  textRow: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: spacing.gutter},
  clock: {width: 48, alignItems: 'center'},
});

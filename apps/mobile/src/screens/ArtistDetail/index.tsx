/**
 * @file index.tsx
 * @description Artist screen (Design v2, R5.6). Full-width photo fading into
 *   the background with the name and "N albums · M songs in your library";
 *   Play and Shuffle; the popular tracks (the server's, else the online
 *   ranking, played from the server copy when the song is on it); the
 *   releases (all, albums, singles, compilations); albums of others it appears on;
 *   similar artists. Landscape:
 *   photo and actions in a fixed column, the rest scrolls on the right.
 *   Playback goes through the playback engine (playFromList).
 * @author DoodzProg
 * @version 2.5.1
 * @license CC-BY-NC-4.0
 */
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {isOnlineId} from '../../services/onlineIds';
import {Image, StyleSheet, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {useActiveTrack, usePlaybackState, isPlayingState} from '../../services/player';
import DetailScaffold from '../../components/detail/DetailScaffold';
import {PlayShuffleRow} from '../../components/detail/DetailParts';
import {RadioIcon} from '../../components/icons';
import {startRadio} from '../../services/playback/startRadio';
import {deezerArtistId} from '../../services/onlineIds';
import {toast} from '../../components/ui/Toast';
import {usePlayButton} from '../../hooks/usePlayButton';
import {AlbumCard, ArtistBubble, HomeShelf} from '../../components/home/HomeCards';
import TrackRow, {downloadStateOf} from '../../components/ui/TrackRow';
import Text from '../../components/ui/Text';
import Chip from '../../components/ui/Chip';
import PressableScale from '../../components/ui/PressableScale';
import Raised from '../../components/ui/Raised';
import SectionHeader from '../../components/ui/SectionHeader';
import EmptyState from '../../components/ui/EmptyState';
import ArtistAvatar from '../../components/ui/ArtistAvatar';
import AddToPlaylistSheet from '../../components/AddToPlaylistSheet';
import SongOptionsSheet from '../../components/SongOptionsSheet';
import {showToast} from '../../components/Toast';
import {subsonicGet, getStreamUrl, getCoverArtUrl} from '../../api/client';
import {getDeezerArtistId, getDeezerArtistTopTracks, getDeezerRelatedArtists, getArtistImage, type DeezerArtist, type DeezerTrack} from '../../api/deezer';
import {getServerTopSongs} from '../../api/endpoints/search';
import {useIsMusonicServer} from '../../hooks/useIsMusonicServer';
import {playFromList, addSongToQueue} from '../../services/playback/launchers';
import {usePlayerStore, type Track} from '../../store/playerStore';
import {useDownloadStore} from '../../store/downloadStore';
import {useSettingsStore} from '../../store/settingsStore';
import {colors, spacing} from '../../theme';
import {useT, getT} from '../../i18n';
import type {SubsonicAlbum, SubsonicSong} from '../../api/types';
import type {LibraryStackParams} from '../../navigation/types';
import {isCompilation, isSingle, mergePopular, releases, fold, type Popular, type Releases} from './artistModel';
import {useDownloadStatuses} from '../../hooks/useDownloadStatuses';

const HERO_HEIGHT = 380;
const SIDE_PHOTO = 160;
/** Popular songs shown at first, then after "Show more" (all of them after "See all"). */
const POPULAR = 5;
const POPULAR_MORE = 10;
/** Longest online ranking asked for: what Play goes through after the top songs. */
const RANKING = 100;


function toTrack(s: SubsonicSong): Track {
  const cover = s.coverArt || s.id;
  return {
    id: String(s.id), title: s.title, artist: s.artist, artistId: s.artistId, album: s.album,
    duration: s.duration || 0, coverArt: cover, replayGain: s.replayGain,
    streamUrl: getStreamUrl(s.id), url: getStreamUrl(s.id), artwork: getCoverArtUrl(cover, 300),
  };
}

/** The songs of the artist's first 8 albums on the server (to match the online ranking). */
async function artistSongs(albums: readonly SubsonicAlbum[]): Promise<SubsonicSong[]> {
  const lists = await Promise.all(albums.filter(a => !String(a.id).startsWith('ext-')).slice(0, 8).map(a =>
    subsonicGet<any>('getAlbum.view', {id: a.id}).then(r => (r.album?.song ?? []) as SubsonicSong[]).catch(() => [])));
  return lists.flat();
}

export default function ArtistDetailScreen() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<LibraryStackParams, 'ArtistDetail'>>();
  const {artistId: routeId, artistName: routeName} = useRoute<RouteProp<LibraryStackParams, 'ArtistDetail'>>().params;

  const [name, setName] = useState(routeName ?? '');
  const [serverId, setServerId] = useState<string | undefined>(routeId);
  const [photo, setPhoto] = useState<string | null>(null);
  const [albums, setAlbums] = useState<SubsonicAlbum[]>([]);
  // Albums of others the artist is credited on (Musonic Server's `appearsOn`).
  const [appearsOn, setAppearsOn] = useState<SubsonicAlbum[]>([]);
  const [popular, setPopular] = useState<Popular[]>([]);
  // How many popular songs are shown: POPULAR, POPULAR_MORE, or all.
  const [popularShown, setPopularShown] = useState(POPULAR);
  const [releaseKind, setReleaseKind] = useState<Releases>('all');
  const [similar, setSimilar] = useState<DeezerArtist[]>([]);
  const [onlineArtist, setOnlineArtist] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  // The artist itself could not be loaded; `attempt` reloads.
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = () => { setLoading(true); setAttempt(a => a + 1); };
  const isOfflineMode = useSettingsStore(s => s.isOfflineMode);
  const musonic = useIsMusonicServer();
  const [menuSong, setMenuSong] = useState<SubsonicSong | null>(null);
  const [addTo, setAddTo] = useState<SubsonicSong | null>(null);

  const active = useActiveTrack();
  const {state} = usePlaybackState();
  const shuffleMode = usePlayerStore(s => s.shuffleMode);
  const toggleShuffle = usePlayerStore(s => s.toggleShuffle);
  const likedSongIds = usePlayerStore(s => s.likedSongIds);
  const overrides = usePlayerStore(s => s.localLikeOverrides);
  const toggleLike = usePlayerStore(s => s.toggleLike);
  const downloads = useDownloadStore(s => s.downloads);
  const activeDownloads = useDownloadStatuses();

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    (async () => {
      try {
        let id = routeId;
        if (!id && routeName) {
          const res = await subsonicGet<any>('search3.view', {query: routeName, artistCount: 5, albumCount: 0, songCount: 0});
          const hit = (res.searchResult3?.artist ?? []).find((a: any) => a.name?.toLowerCase() === routeName.toLowerCase());
          id = hit?.id;
        }
        let artistName = routeName ?? '';
        let librarySongs: SubsonicSong[] = [];
        let artistAlbums: SubsonicAlbum[] = [];
        // Online ids (ext-…, dz-…) are not in the library: no albums, no library songs.
        const onServer = !!id && !isOnlineId(id);
        // All the artist's songs in the library (most played first): the popular songs are
        // played from them when the library has them, and are them without a ranking.
        const libraryOf = (artist: string) => subsonicGet<any>('getTopSongs.view', {artist, count: 500})
          .then(top => (top.topSongs?.song ?? []) as SubsonicSong[])
          .catch(() => [] as SubsonicSong[]); // Optional.
        // With the name known from the route, they load alongside the artist.
        const early = onServer && routeName ? libraryOf(routeName) : null;
        // The online ranking's artist too (ADR-036 A): one wait instead of two in a row.
        const online = !useSettingsStore.getState().isOfflineMode;
        const earlyDeezer = online && routeName ? getDeezerArtistId(routeName).catch(() => null) : null;
        // Musonic Server ranks the popular songs itself (ADR-036 B): asked alongside the artist.
        const serverTop = (artist: string) => (online && musonic ? getServerTopSongs(artist, RANKING) : Promise.resolve(null));
        const earlyTop = routeName ? serverTop(routeName) : null;
        if (onServer) {
          const res = await subsonicGet<any>('getArtist.view', {id});
          const artist = res.artist || {};
          artistName = artist.name || artistName;
          artistAlbums = artist.album || [];
          if (!cancelled) {
            setServerId(id);
            setAlbums(artistAlbums);
            setAppearsOn(artist.appearsOn || []);
          }
          librarySongs = await (early && artistName === routeName ? early : libraryOf(artistName));
        }
        if (cancelled) return;
        setName(artistName || getT().artistDetail.unknownArtist);
        if (!artistName) return;
        const local = librarySongs.map(song => ({song, online: isOnlineId(song.id)}));
        // Offline, only the library.
        if (useSettingsStore.getState().isOfflineMode) { setPopular(local); return; }
        getArtistImage(artistName, true).then(url => { if (!cancelled && url) setPhoto(url); }).catch(() => {});
        const top = await (earlyTop && artistName === routeName ? earlyTop : serverTop(artistName));
        if (cancelled) return;
        if (top?.ranked) {
          setPopular(top.songs.map(song => ({song, online: isOnlineId(song.id)})));
          setLoading(false);
        }
        const deezerId = await (earlyDeezer && artistName === routeName ? earlyDeezer : getDeezerArtistId(artistName).catch(() => null));
        if (cancelled) return;
        setOnlineArtist(deezerId);
        if (deezerId) getDeezerRelatedArtists(deezerId, 10).then(list => { if (!cancelled) setSimilar(list); }).catch(() => {});
        // The real ranking (as on streaming services), each song played from the library copy
        // when there is one; the library alone when the online one does not answer.
        if (top?.ranked) return;
        const ranking = deezerId ? await getDeezerArtistTopTracks(deezerId, RANKING).catch(() => [] as DeezerTrack[]) : [];
        if (cancelled) return;
        const songs = librarySongs.length ? librarySongs : await artistSongs(artistAlbums);
        if (!cancelled) setPopular(mergePopular(ranking, songs));
      } catch {
        if (!cancelled) {
          setName(n => n || getT().artistDetail.unknownArtist);
          setFailed(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [routeId, routeName, attempt, musonic]);

  const tracks = useMemo(() => popular.map(p => toTrack(p.song)), [popular]);
  const source = useMemo(() => ({type: 'artist' as const, id: serverId ?? name, name}), [serverId, name]);
  const playAll = useCallback(() => { if (tracks.length) playFromList(source, tracks); }, [source, tracks]);
  const playButton = usePlayButton(source, playAll);

  // The server also lists online albums (ext-…) of the artist: only its own count as "in your library".
  const ownAlbums = albums.filter(a => !isOnlineId(a.id));
  const songTotal = ownAlbums.reduce((sum, a) => sum + (a.songCount || 0), 0);
  const subtitle = ownAlbums.length ? t.artistDetail.inLibrary(ownAlbums.length, songTotal) : t.artistDetail.onlineArtist;
  const shown = popular.slice(0, popularShown);
  const shownReleases = useMemo(() => releases(albums, releaseKind), [albums, releaseKind]);

  const renderItem = useCallback(({item, index}: {item: Popular; index: number}) => {
    const id = String(item.song.id);
    const isCurrent = active?.id != null && String(active.id) === id;
    return (
      <TrackRow
        title={item.song.title}
        // The album, unless it is the song's own single; then the other artists, if any.
        subtitle={fold(item.song.album ?? '') !== fold(item.song.title) ? item.song.album : item.song.artist !== name ? item.song.artist : undefined}
        coverId={item.song.coverArt}
        badges={item.online ? ['online'] : undefined}
        playback={isCurrent ? (isPlayingState(state) ? 'playing' : 'current') : 'idle'}
        liked={overrides[id] ?? likedSongIds.has(id)}
        download={downloadStateOf(id, downloads, activeDownloads)}
        onPress={() => playFromList(source, tracks, index)}
        onLongPress={() => setMenuSong(item.song)}
        onToggleLike={() => toggleLike(id, item.song.title, item.song.artist)}
        onAddToPlaylist={() => setAddTo(item.song)}
        onDownload={() => useDownloadStore.getState().enqueueTrack(item.song)}
        onAddToQueue={() => addSongToQueue(item.song)}
      />
    );
  }, [active?.id, state, overrides, likedSongIds, downloads, activeDownloads, source, tracks, toggleLike, name]);

  // The radio starts from the library artist, else from the online one.
  const radioSeed = serverId ?? (onlineArtist ? deezerArtistId(onlineArtist) : undefined);
  const radioBusy = useRef(false);
  const playRadio = useCallback(async () => {
    if (!radioSeed || radioBusy.current) return;
    radioBusy.current = true;
    toast.show(getT().songOptions.radioStarting);
    const ok = await startRadio(radioSeed, name).catch(() => false);
    radioBusy.current = false;
    if (!ok) toast.error(getT().songOptions.radioEmpty);
  }, [radioSeed, name]);

  const playRow = (
    <PlayShuffleRow
      round
      onPlay={playButton.onPlay}
      playing={playButton.playing}
      onShuffle={toggleShuffle}
      shuffleMode={shuffleMode}
      disabled={!tracks.length}
      extra={radioSeed && !isOfflineMode ? (
        <PressableScale onPress={playRadio} haptic="light" accessibilityLabel={t.songOptions.startRadio} style={styles.radio}>
          <RadioIcon size={18} color={colors.textPrimary} />
          <Text variant="subhead" style={styles.radioLabel}>{t.artistDetail.radio}</Text>
        </PressableScale>
      ) : null}
    />
  );

  const popularTitle = shown.length ? (
    <View style={styles.sectionHeader}>
      <SectionHeader
        title={t.artistDetail.popularSongs}
        onSeeAll={popular.length > popularShown ? () => setPopularShown(popular.length) : undefined} />
    </View>
  ) : null;

  const hero = (
    <View>
      <View style={[styles.photo, {height: HERO_HEIGHT + insets.top}]}>
        {photo ? <Image source={{uri: photo}} style={StyleSheet.absoluteFill} resizeMode="cover" /> : <View style={[StyleSheet.absoluteFill, styles.noPhoto]} />}
        <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.6)', colors.background]} locations={[0.45, 0.8, 1]} style={StyleSheet.absoluteFill} />
        <View style={styles.heroText}>
          <Text variant="largeTitle" numberOfLines={2} style={styles.name}>{name}</Text>
          {subtitle ? <Text variant="footnote" style={styles.heroSub}>{subtitle}</Text> : null}
        </View>
      </View>
      <View style={styles.playSpacing}>{playRow}</View>
      {popularTitle}
    </View>
  );

  const side = (
    <View>
      <Raised radius={SIDE_PHOTO / 2} shadow={false} style={styles.sideCover}>
        <ArtistAvatar name={name} imageUrl={photo ?? undefined} size={SIDE_PHOTO} />
      </Raised>
      <Text variant="title2" numberOfLines={2} style={styles.sideName}>{name}</Text>
      {subtitle ? <Text variant="footnote" color="textSecondary">{subtitle}</Text> : null}
      <View style={styles.sidePlay}>{playRow}</View>
    </View>
  );

  // "Show more" (5 → 10), then "Show less" once more than 5 are shown.
  const more = popular.length > POPULAR ? (
    <PressableScale
      onPress={() => setPopularShown(n => (n > POPULAR ? POPULAR : POPULAR_MORE))}
      accessibilityRole="button"
      style={styles.more}>
      <Text variant="subhead" color="textSecondary" style={styles.moreLabel}>
        {popularShown > POPULAR ? t.artistDetail.showLess : t.artistDetail.showMore}
      </Text>
    </PressableScale>
  ) : null;

  const hasSingles = albums.some(isSingle);
  const hasCompilations = albums.some(isCompilation);
  const kinds: Releases[] = ['all', 'albums', 'singles', ...(hasCompilations ? ['compilations' as const] : [])];
  const footer = (
    <View>
      {more}
      <View style={styles.footer}>
      {shownReleases.length || releaseKind !== 'all' ? (
        <View style={styles.sectionHeader}><SectionHeader title={t.artistDetail.releases} /></View>
      ) : null}
      {(hasSingles || hasCompilations) && albums.length > 1 ? (
        <View style={styles.chips}>
          {kinds.map(k => (
            <Chip key={k} label={t.artistDetail.releaseKinds[k]} selected={releaseKind === k} onPress={() => setReleaseKind(k)} />
          ))}
        </View>
      ) : null}
      <HomeShelf
        title=""
        data={shownReleases}
        keyOf={a => a.id}
        renderItem={a => (
          <AlbumCard
            name={a.name}
            subtitle={[a.year, String(a.id).startsWith('ext-') ? t.ui.badgeOnline : ''].filter(Boolean).join(' · ') || undefined}
            coverId={a.coverArt} onPress={() => navigation.push('AlbumDetail', {albumId: a.id})} />
        )}
      />
      <HomeShelf
        title={t.artistDetail.appearsOn}
        data={appearsOn}
        keyOf={a => `on-${a.id}`}
        renderItem={a => (
          <AlbumCard
            name={a.name}
            subtitle={[a.artist, a.year].filter(Boolean).join(' · ') || undefined}
            coverId={a.coverArt} onPress={() => navigation.push('AlbumDetail', {albumId: a.id})} />
        )}
      />
      <HomeShelf
        title={t.artistDetail.similarArtists}
        data={similar}
        keyOf={a => `sim-${a.id}`}
        gap={16}
        renderItem={a => (
          <ArtistBubble name={a.name} imageUrl={a.picture_medium} onPress={() => navigation.push('ArtistDetail', {artistName: a.name})} />
        )}
      />
      </View>
    </View>
  );

  return (
    <>
      <DetailScaffold
        title={name}
        fullBleed
        hero={hero}
        side={side}
        showTitleAt={HERO_HEIGHT - 60}
        data={shown}
        renderItem={renderItem}
        keyExtractor={p => String(p.song.id)}
        footer={footer}
        loading={loading}
        empty={failed
          ? isOfflineMode
            ? <EmptyState title={t.common.offlineUnavailable} message={t.common.offlineUnavailableMessage} />
            : <EmptyState title={t.common.loadError} message={t.common.loadErrorMessage} action={{label: t.common.retry, onPress: retry}} />
          : !albums.length ? <EmptyState title={t.artistDetail.empty} /> : null}
      />
      <SongOptionsSheet
        visible={!!menuSong}
        onClose={() => setMenuSong(null)}
        track={menuSong}
        onToast={showToast}
        onNavigateAlbum={albumId => navigation.push('AlbumDetail', {albumId})}
        onNavigateArtist={(artistId, artistName) => navigation.push('ArtistDetail', {artistId, artistName})}
      />
      <AddToPlaylistSheet
        visible={!!addTo}
        onClose={() => setAddTo(null)}
        trackId={addTo ? String(addTo.id) : undefined}
        trackTitle={addTo?.title}
        onToast={showToast}
      />
    </>
  );
}

const styles = StyleSheet.create({
  photo: {justifyContent: 'flex-end', overflow: 'hidden'},
  noPhoto: {backgroundColor: colors.surface1},
  heroText: {paddingHorizontal: spacing.gutter, paddingBottom: spacing.m, gap: 4},
  name: {fontSize: 40, lineHeight: 44, fontWeight: '800', letterSpacing: -1},
  heroSub: {color: 'rgba(255,255,255,0.75)'},
  playSpacing: {paddingTop: 14, paddingBottom: 22},
  sectionHeader: {paddingHorizontal: spacing.gutter, paddingBottom: 4},
  footer: {paddingTop: 26},
  more: {alignSelf: 'flex-start', marginLeft: spacing.gutter, marginTop: 8, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.separator},
  moreLabel: {fontWeight: '600', color: colors.textPrimary},
  chips: {flexDirection: 'row', gap: 8, paddingHorizontal: spacing.gutter, paddingBottom: 12},
  radio: {height: 40, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.fill, flexDirection: 'row', alignItems: 'center', gap: 8},
  radioLabel: {fontWeight: '600'},
  sideCover: {alignSelf: 'flex-start'},
  sideName: {marginTop: 12},
  sidePlay: {marginTop: 16, marginHorizontal: -spacing.gutter},
});


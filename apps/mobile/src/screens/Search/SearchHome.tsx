/**
 * @file SearchHome.tsx
 * @description Search landing screen (Design v2, R5.2). Large title with the
 *   account avatar, a search field that opens the live search, then the
 *   discovery shelves of the server (`getMusonicDiscover`): "For you", two
 *   "In the same style as …" and "Artists to discover", all artists like the
 *   ones played and never them, a new pick on every visit (pull to get
 *   another). A tapped song plays alone, then autoplay (ADR-009 A8). Same
 *   page as the web.
 * @author DoodzProg
 * @version 3.0.1
 * @license CC-BY-NC-4.0
 */
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Pressable, RefreshControl, StatusBar, StyleSheet, View} from 'react-native';
import Animated from 'react-native-reanimated';
import {useNavigation} from '@react-navigation/native';
import {LargeTitle, LargeTitleHeader, useLargeTitleInset, useLargeTitleScroll} from '../../components/ui/LargeTitleHeader';
import Text from '../../components/ui/Text';
import EmptyState from '../../components/ui/EmptyState';
import {SkeletonShelf} from '../../components/ui/Skeleton';
import HeaderStart from '../../components/shell/HeaderStart';
import {AlbumCard, ArtistBubble, HomeShelf} from '../../components/home/HomeCards';
import {SearchIcon} from '../../components/icons';
import {colors, radii, spacing} from '../../theme';
import {useT} from '../../i18n';
import {useSettingsStore} from '../../store/settingsStore';
import {useLandscapeSidebarPadding} from '../../hooks/useLandscapeSidebarPadding';
import {getDiscover, type Discover} from '../../api/endpoints/library';
import {playFromList} from '../../services/playback/launchers';
import {songToTrack} from '../../utils/songToTrack';
import {useDockInset} from '../../navigation/dockLayout';
import type {SubsonicSong} from '../../api/types';

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function SearchHome() {
  const dockInset = useDockInset();
  const t = useT();
  const navigation = useNavigation<any>();
  const isOfflineMode = useSettingsStore(s => s.isOfflineMode);
  const isFullscreenMode = useSettingsStore(s => s.isFullscreenMode);
  const landscapePadding = useLandscapeSidebarPadding();
  const {scrollY, onScroll} = useLargeTitleScroll();
  const top = useLargeTitleInset();

  const [discover, setDiscover] = useState<Discover | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Artists like the ones played, never them: a new pick on every visit (server, getMusonicDiscover).
  const load = useCallback(async (pull = false) => {
    if (isOfflineMode) { setDiscover(null); setLoading(false); return; }
    if (pull) setRefreshing(true); else setLoading(true);
    const found = await getDiscover().catch(() => null);
    if (!mountedRef.current) return;
    setDiscover(found);
    setLoading(false);
    setRefreshing(false);
  }, [isOfflineMode]);

  useEffect(() => {
    load();
  }, [load]);

  // A song found plays alone, then autoplay follows (playback engine, ADR-009 A8).
  const play = useCallback((song: SubsonicSong) => {
    playFromList({type: 'search'}, [songToTrack(song)], 0);
  }, []);

  const empty = !discover || (discover.forYou.length === 0 && discover.sameStyle.length === 0 && discover.artists.length === 0);
  const openSearch = () => navigation.navigate('SearchActive');
  const songShelf = (title: string, songs: SubsonicSong[], subtitle?: string) => (
    <HomeShelf
      key={title}
      title={title}
      subtitle={subtitle}
      data={songs}
      keyOf={song => `${title}-${song.id}`}
      renderItem={song => (
        <AlbumCard
          name={song.title}
          subtitle={[t.search.trackType, song.artist].filter(Boolean).join(' · ')}
          coverId={song.coverArt}
          onPress={() => play(song)}
        />
      )}
    />
  );

  return (
    <View style={[styles.root, landscapePadding]}>
      <StatusBar barStyle="light-content" backgroundColor={colors.background} hidden={isFullscreenMode} />
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        refreshControl={
          isOfflineMode ? undefined : (
            <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.accent} progressViewOffset={top} />
          )
        }
        contentContainerStyle={{paddingTop: top, paddingBottom: dockInset + spacing.m}}>
        <LargeTitle title={t.search.headerTitle} scrollY={scrollY} />

        <Pressable
          onPress={openSearch}
          accessibilityRole="search"
          accessibilityLabel={t.search.placeholder}
          android_ripple={{color: colors.fill}}
          style={styles.field}>
          <SearchIcon size={18} color={colors.textSecondary} />
          <Text variant="body" color="textSecondary" numberOfLines={1}>{t.search.placeholder}</Text>
        </Pressable>

        {isOfflineMode ? <EmptyState title={t.search.offlineEmptyState} /> : null}
        {!isOfflineMode && loading ? <><SkeletonShelf /><SkeletonShelf /></> : null}
        {!isOfflineMode && !loading && empty ? <EmptyState title={t.search.discover.empty} /> : null}

        {!isOfflineMode && !loading && discover ? (
          <>
            {discover.forYou.length > 0 ? songShelf(t.search.discover.forYou, discover.forYou, t.search.discover.forYouHint) : null}
            {discover.sameStyle.map(s => songShelf(t.search.discover.sameStyle(s.artist), s.songs))}
            <HomeShelf
              title={t.search.discover.artistsToDiscover}
              data={discover.artists}
              keyOf={a => `discover-artist-${a.id}`}
              renderItem={a => (
                <ArtistBubble
                  name={a.name}
                  coverId={a.coverArt}
                  imageUrl={a.artistImageUrl}
                  onPress={() => navigation.navigate('ArtistDetail', {artistId: a.id, artistName: a.name})}
                />
              )}
            />
          </>
        ) : null}
      </Animated.ScrollView>

      <LargeTitleHeader title={t.search.headerTitle} scrollY={scrollY} align="left" right={<HeaderStart />} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.background},
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    // Same look as the shared SearchField.
    height: 40,
    marginHorizontal: spacing.gutter,
    marginBottom: spacing.s,
    paddingHorizontal: 10,
    borderRadius: radii.tile,
    backgroundColor: colors.fill,
    overflow: 'hidden',
  },
});

/**
 * @file GenreGrid.tsx
 * @description "Play by genre" under the playlists of the Library, as the web
 *   client: each genre of the server with its number of songs, most filled
 *   first; a tile opens the genre page (MixDetail in browse mode: all its
 *   songs). Loaded once per visit; hidden offline and while the list is empty.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import React, {useEffect, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {getGenres, type SubsonicGenre} from '../../api/endpoints/library';
import Text from '../../components/ui/Text';
import PressableScale from '../../components/ui/PressableScale';
import {colors, radii, spacing} from '../../theme';
import {useT} from '../../i18n';

const GAP = 10;

export default function GenreGrid({onOpen}: {onOpen: (genre: string) => void}) {
  const t = useT();
  const [genres, setGenres] = useState<SubsonicGenre[]>([]);
  useEffect(() => {
    let alive = true;
    // "<unknown>": the songs without a genre, not a genre to play.
    getGenres().then(g => alive && setGenres(g.filter(x => !/^<?unknown>?$/i.test(x.value.trim())))).catch(() => {});
    return () => { alive = false; };
  }, []);
  if (genres.length === 0) return null;

  return (
    <View style={styles.root}>
      <Text variant="title2" accessibilityRole="header" style={styles.title}>{t.library.byGenre}</Text>
      <View style={styles.grid}>
        {genres.map(g => (
          <PressableScale
            key={g.value}
            style={styles.tile}
            onPress={() => onOpen(g.value)}
            accessibilityRole="button"
            accessibilityLabel={`${g.value}, ${t.allSongs.trackCount(g.songCount)}`}>
            <Text variant="headline" numberOfLines={1}>{g.value}</Text>
            <Text variant="footnote" color="textSecondary">{t.allSongs.trackCount(g.songCount)}</Text>
          </PressableScale>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {paddingHorizontal: spacing.gutter, paddingTop: 28},
  title: {marginBottom: 12},
  grid: {flexDirection: 'row', flexWrap: 'wrap', gap: GAP},
  tile: {
    flexBasis: '47%',
    flexGrow: 1,
    minHeight: 64,
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radii.card / 2,
    backgroundColor: colors.surface1,
  },
});

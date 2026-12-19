/**
 * @file index.tsx
 * @description Listening statistics of the account (ADR-038, issue #28): a month, a year or
 *   all time, moved back and forth between the first play and today, counted by the server
 *   in the phone's time zone. Key figures, top artists, songs, albums and genres, the hours
 *   one listens, decades, discoveries, and the recap of the period when it is ready.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {ActivityIndicator, StatusBar, StyleSheet, View} from 'react-native';
import Animated from 'react-native-reanimated';
import {useNavigation} from '@react-navigation/native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {
  canShift,
  currentPeriod,
  listeningMoment,
  localTimeZone,
  periodLabel,
  shiftPeriod,
  type ListeningStats,
  type PeriodKind,
} from '@musonic/core/stats';
import {recapText} from '@musonic/core/stats';
import {
  LargeTitle,
  LargeTitleHeader,
  useLargeTitleInset,
  useLargeTitleScroll,
} from '../../components/ui/LargeTitleHeader';
import SegmentedControl from '../../components/ui/SegmentedControl';
import PressableScale from '../../components/ui/PressableScale';
import Button from '../../components/ui/Button';
import Text from '../../components/ui/Text';
import Cover from '../../components/ui/Cover';
import EmptyState from '../../components/ui/EmptyState';
import {BackArrowIcon, ChevronRightIcon} from '../../components/icons';
import {getListeningStats} from '../../api/endpoints/stats';
import {useAccountRecaps} from '../../store/recapStore';
import {useSettingsStore} from '../../store/settingsStore';
import {useDockInset} from '../../navigation/dockLayout';
import {colors, radii, spacing} from '../../theme';
import {useLocale, useT} from '../../i18n';

/** Rows shown in each top list. */
const SHOWN = 5;

export default function StatsScreen() {
  const t = useT();
  const locale = useLocale();
  const navigation = useNavigation<any>();
  const {scrollY, onScroll} = useLargeTitleScroll();
  const top = useLargeTitleInset();
  const dockInset = useDockInset();
  const insets = useSafeAreaInsets();
  const fullscreen = useSettingsStore(s => s.isFullscreenMode);
  const {recaps} = useAccountRecaps();
  const tz = useMemo(localTimeZone, []);
  const [kind, setKind] = useState<PeriodKind>('month');
  const [period, setPeriod] = useState(() => currentPeriod('month', Date.now(), tz));
  const [stats, setStats] = useState<ListeningStats | null>(null);
  const [historyStart, setHistoryStart] = useState<number | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');

  const load = useCallback(() => {
    let live = true;
    setState('loading');
    getListeningStats(period)
      .then(s => {
        if (!live) return;
        setStats(s);
        if (s) setHistoryStart(s.historyStart);
        setState(s ? 'ready' : 'failed');
      })
      .catch(() => live && setState('failed'));
    return () => {
      live = false;
    };
  }, [period]);

  useEffect(load, [load]);

  const choose = (next: PeriodKind) => {
    setKind(next);
    setPeriod(currentPeriod(next, Date.now(), tz));
  };
  const now = Date.now();
  const back = canShift(period, -1, historyStart, now, tz);
  const forth = canShift(period, 1, historyStart, now, tz);
  const recap = recaps.find(r => r.period === period);

  const openArtist = (id?: string, name?: string) =>
    navigation.navigate('ArtistDetail', id ? {artistId: id} : {artistName: name});
  const openAlbum = (albumId?: string) => albumId && navigation.navigate('AlbumDetail', {albumId});

  const picker = (
    <View style={styles.picker}>
      <SegmentedControl<PeriodKind>
        options={[
          {value: 'month', label: t.stats.month},
          {value: 'year', label: t.stats.year},
          {value: 'all', label: t.stats.all},
        ]}
        value={kind}
        onChange={choose}
      />
      {kind !== 'all' ? (
        <View style={styles.stepper}>
          <Button
            variant="icon"
            size={36}
            accessibilityLabel={t.stats.previous}
            disabled={!back}
            onPress={() => setPeriod(p => shiftPeriod(p, -1))}
            icon={
              <View style={styles.flip}>
                <ChevronRightIcon size={18} color={back ? colors.textPrimary : colors.textSecondary} />
              </View>
            }
          />
          <Text variant="headline" style={styles.stepperLabel}>
            {periodLabel(period, locale)}
          </Text>
          <Button
            variant="icon"
            size={36}
            accessibilityLabel={t.stats.next}
            disabled={!forth}
            onPress={() => setPeriod(p => shiftPeriod(p, 1))}
            icon={<ChevronRightIcon size={18} color={forth ? colors.textPrimary : colors.textSecondary} />}
          />
        </View>
      ) : null}
    </View>
  );

  let body: React.ReactNode;
  if (state === 'loading' && !stats) {
    body = <ActivityIndicator color={colors.accent} style={styles.spinner} />;
  } else if (state === 'failed') {
    body = <EmptyState title={t.stats.error} action={{label: t.stats.retry, onPress: load}} />;
  } else if (!stats || stats.totals.plays === 0) {
    body = <EmptyState title={t.stats.empty} message={t.stats.emptyHint} />;
  } else {
    body = (
      <StatsBody
        stats={stats}
        locale={locale}
        onArtist={openArtist}
        onAlbum={openAlbum}
        recapLabel={recap ? t.stats.seeRecap : null}
        onRecap={() => recap && navigation.navigate('Recap', {period: recap.period})}
      />
    );
  }

  return (
    <View style={[styles.root, {paddingLeft: insets.left, paddingRight: insets.right}]}>
      <StatusBar barStyle="light-content" backgroundColor={colors.background} hidden={fullscreen} />
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.column, {paddingTop: top, paddingBottom: dockInset + spacing.l}]}
      >
        <LargeTitle title={t.stats.title} scrollY={scrollY} />
        <Text variant="footnote" color="textSecondary" style={styles.beta}>
          {t.stats.beta}
        </Text>
        {picker}
        <View style={[styles.body, state === 'loading' && stats ? styles.dim : null]}>{body}</View>
      </Animated.ScrollView>
      <LargeTitleHeader
        title={t.stats.title}
        scrollY={scrollY}
        besideRail={false}
        left={
          <Button
            variant="icon"
            size={36}
            accessibilityLabel={t.common.back}
            onPress={() => navigation.goBack()}
            icon={<BackArrowIcon size={18} color={colors.textPrimary} />}
          />
        }
      />
    </View>
  );
}

type BodyProps = {
  stats: ListeningStats;
  locale: 'fr' | 'en';
  onArtist: (id?: string, name?: string) => void;
  onAlbum: (albumId?: string) => void;
  recapLabel: string | null;
  onRecap: () => void;
};

function StatsBody({stats, locale, onArtist, onAlbum, recapLabel, onRecap}: BodyProps) {
  const t = useT();
  const number = (n: number) => n.toLocaleString(locale === 'fr' ? 'fr-FR' : 'en-US');
  const moment = listeningMoment(stats.hours);
  const since =
    stats.historyStart !== null && stats.historyStart > stats.from
      ? new Date(stats.historyStart).toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-US', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })
      : null;
  const decadeTotal = stats.decades.reduce((s, d) => s + d.plays, 0);

  return (
    <View style={styles.sections}>
      <View style={styles.figures}>
        <Figure
          value={number(stats.totals.minutes)}
          label={t.stats.minutes}
          note={recapText(locale).hoursShort(stats.totals.minutes)}
        />
        <Figure value={number(stats.totals.plays)} label={t.stats.plays} />
        <Figure value={number(stats.totals.artists)} label={t.stats.artists} />
      </View>
      {since ? (
        <Text variant="footnote" color="textSecondary">
          {t.stats.since(since)}
        </Text>
      ) : null}
      {recapLabel ? <Button variant="filled" label={recapLabel} onPress={onRecap} /> : null}

      <Section title={t.stats.topArtists}>
        {stats.topArtists.slice(0, SHOWN).map((a, i) => (
          <RankRow
            key={`${a.id ?? a.name}`}
            rank={i + 1}
            cover={a.coverArt}
            round
            title={a.name}
            subtitle={t.stats.playsCount(a.plays)}
            onPress={() => onArtist(a.id, a.name)}
          />
        ))}
      </Section>

      <Section title={t.stats.topTracks}>
        {stats.topTracks.slice(0, SHOWN).map((s, i) => (
          <RankRow
            key={`${s.id ?? s.title}-${i}`}
            rank={i + 1}
            cover={s.coverArt}
            title={s.title}
            subtitle={`${s.artist} · ${t.stats.playsCount(s.plays)}`}
            onPress={s.albumId ? () => onAlbum(s.albumId) : undefined}
          />
        ))}
      </Section>

      {stats.topAlbums.length > 0 ? (
        <Section title={t.stats.topAlbums}>
          {stats.topAlbums.slice(0, SHOWN).map((a, i) => (
            <RankRow
              key={`${a.id ?? a.name}-${i}`}
              rank={i + 1}
              cover={a.coverArt}
              title={a.name}
              subtitle={`${a.artist} · ${t.stats.playsCount(a.plays)}`}
              onPress={a.id ? () => onAlbum(a.id) : undefined}
            />
          ))}
        </Section>
      ) : null}

      {stats.topGenres.length > 0 ? (
        <Section title={t.stats.genres}>
          {stats.topGenres.map(g => (
            <ShareBar key={g.name} label={g.name} share={g.share} />
          ))}
        </Section>
      ) : null}

      <Section title={t.stats.hours} subtitle={moment ? t.stats.moment[moment] : undefined}>
        <HourBars hours={stats.hours} />
      </Section>

      {decadeTotal > 0 ? (
        <Section
          title={t.stats.decades}
          subtitle={
            stats.unknownYearShare > 0.2 ? t.stats.unknownYears(Math.round(stats.unknownYearShare * 100)) : undefined
          }
        >
          {stats.decades.map(d => (
            <ShareBar key={d.decade} label={`${d.decade}s`} share={d.plays / decadeTotal} />
          ))}
        </Section>
      ) : null}

      {stats.discoveries.count > 0 ? (
        <Section title={t.stats.discoveries} subtitle={t.stats.discovered(stats.discoveries.count)}>
          {stats.discoveries.artists.map((a, i) => (
            <RankRow
              key={`${a.id ?? a.name}`}
              rank={i + 1}
              cover={a.coverArt}
              round
              title={a.name}
              subtitle={t.stats.playsCount(a.plays)}
              onPress={() => onArtist(a.id, a.name)}
            />
          ))}
        </Section>
      ) : null}
    </View>
  );
}

function Figure({value, label, note}: {value: string; label: string; note?: string}) {
  return (
    <View style={styles.figure}>
      <Text variant="title2" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text variant="footnote" color="textSecondary" numberOfLines={2}>
        {label}
      </Text>
      {note ? (
        <Text variant="footnote" color="textSecondary" numberOfLines={1}>
          {note}
        </Text>
      ) : null}
    </View>
  );
}

function Section({title, subtitle, children}: {title: string; subtitle?: string; children: React.ReactNode}) {
  return (
    <View style={styles.section}>
      <View>
        <Text variant="title3" accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? (
          <Text variant="subhead" color="textSecondary">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

type RowProps = {
  rank: number;
  cover?: string;
  round?: boolean;
  title: string;
  subtitle: string;
  onPress?: () => void;
};

function RankRow({rank, cover, round, title, subtitle, onPress}: RowProps) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={!onPress}
      style={styles.row}
      accessibilityRole={onPress ? 'button' : undefined}
    >
      <Text variant="headline" color="textSecondary" style={styles.rank}>
        {rank}
      </Text>
      <Cover id={cover} size="row" round={round} />
      <View style={styles.rowText}>
        <Text variant="body" numberOfLines={1}>
          {title}
        </Text>
        <Text variant="footnote" color="textSecondary" numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
    </PressableScale>
  );
}

function ShareBar({label, share}: {label: string; share: number}) {
  const pct = Math.round(share * 100);
  return (
    <View style={styles.share}>
      <View style={styles.shareLine}>
        <Text variant="subhead" numberOfLines={1} style={styles.shareLabel}>
          {label}
        </Text>
        <Text variant="subhead" color="textSecondary">
          {pct} %
        </Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, {width: `${Math.max(2, Math.min(100, pct))}%`}]} />
      </View>
    </View>
  );
}

/** 24 bars, one per local hour; the busiest in the accent colour. */
function HourBars({hours}: {hours: number[]}) {
  const most = Math.max(1, ...hours);
  return (
    <View>
      <View style={styles.hours}>
        {hours.map((n, h) => (
          <View key={h} style={styles.hourSlot}>
            <View
              style={[styles.hourBar, {height: `${Math.max(3, (n / most) * 100)}%`}, n === most && styles.hourPeak]}
            />
          </View>
        ))}
      </View>
      <View style={styles.hourScale}>
        {['0 h', '6 h', '12 h', '18 h', '23 h'].map(l => (
          <Text key={l} variant="caption" color="textSecondary">
            {l}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.background},
  column: {width: '100%', maxWidth: 760, alignSelf: 'center'},
  beta: {paddingHorizontal: spacing.m},
  picker: {
    paddingHorizontal: spacing.m,
    paddingTop: spacing.s,
    gap: spacing.s,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepperLabel: {flex: 1, textAlign: 'center'},
  flip: {transform: [{scaleX: -1}]},
  body: {paddingHorizontal: spacing.m, paddingTop: spacing.m},
  dim: {opacity: 0.5},
  spinner: {marginTop: spacing.xxl},
  sections: {gap: spacing.l},
  figures: {flexDirection: 'row', gap: spacing.s},
  figure: {
    flex: 1,
    padding: 12,
    borderRadius: radii.tile,
    backgroundColor: colors.surface1,
    gap: 2,
  },
  section: {gap: spacing.s},
  row: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56},
  rank: {width: 22, textAlign: 'center'},
  rowText: {flex: 1, gap: 2},
  share: {gap: 6},
  shareLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.s,
  },
  shareLabel: {flex: 1},
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.fill,
    overflow: 'hidden',
  },
  fill: {height: '100%', borderRadius: 3, backgroundColor: colors.accent},
  hours: {flexDirection: 'row', alignItems: 'flex-end', height: 96, gap: 3},
  hourSlot: {flex: 1, height: '100%', justifyContent: 'flex-end'},
  hourBar: {
    width: '100%',
    borderRadius: 2,
    backgroundColor: colors.segmentThumb,
  },
  hourPeak: {backgroundColor: colors.accent},
  hourScale: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
  },
});

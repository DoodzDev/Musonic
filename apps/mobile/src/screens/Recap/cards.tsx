/**
 * @file cards.tsx
 * @description One card of a recap (ADR-038), drawn from what `recapCards` decided to show.
 *   Sober (ADR-010): black, white text, the accent for the one figure that matters, covers.
 *   Drawn at the screen's size and, for sharing, in a 9:16 frame of the same layout.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import React from 'react';
import {StyleSheet, View} from 'react-native';
import type {ListeningStats, RecapCard, RecapKind, RecapText, StatsArtist, StatsTrack} from '@musonic/core/stats';
import Text from '../../components/ui/Text';
import Cover from '../../components/ui/Cover';
import {colors, radii, spacing} from '../../theme';

type Props = {
  card: RecapCard;
  kind: RecapKind;
  title: string;
  tz: string;
  text: RecapText;
  locale: 'fr' | 'en';
};

export default function RecapCardView({card, kind, title, tz, text, locale}: Props) {
  const number = (n: number) => n.toLocaleString(locale === 'fr' ? 'fr-FR' : 'en-US');
  switch (card.type) {
    case 'intro':
      return (
        <View style={styles.center}>
          <Text variant="largeTitle" style={styles.centered}>
            {title}
          </Text>
          {card.firstTrack ? (
            <View style={styles.introSong}>
              <Text variant="subhead" color="textSecondary">
                {text.firstSong}
              </Text>
              <Cover id={card.firstTrack.coverArt} size="card" />
              <Text variant="title2" numberOfLines={2} style={styles.centered}>
                {card.firstTrack.title}
              </Text>
              <Text variant="body" color="textSecondary" numberOfLines={1}>
                {card.firstTrack.artist}
              </Text>
              <Text variant="footnote" color="textSecondary">
                {text.firstSongAt(card.firstTrack.at, tz)}
              </Text>
            </View>
          ) : null}
        </View>
      );
    case 'totals':
      return (
        <View style={styles.block}>
          {kind === 'month' ? <Heading>{title}</Heading> : null}
          <Big
            value={number(card.totals.minutes)}
            label={[text.minutes, text.hours(card.totals.minutes)].filter(Boolean).join(', ')}
            accent
          />
          <Text variant="footnote" color="textSecondary">
            {text.minutesNote}
          </Text>
          <View style={styles.grid}>
            <Small value={number(card.totals.plays)} label={text.plays} />
            <Small value={number(card.totals.tracks)} label={text.tracks} />
            <Small value={number(card.totals.artists)} label={text.artists} />
            <Small value={number(card.totals.days)} label={text.days} />
          </View>
        </View>
      );
    case 'topOne':
      return (
        <View style={styles.block}>
          <Heading>{text.artistOfMonth}</Heading>
          <Feature
            cover={card.artist.coverArt}
            round
            title={card.artist.name}
            sub={text.playsCount(card.artist.plays)}
          />
          {card.track ? (
            <>
              <Heading>{text.trackOfMonth}</Heading>
              <Row
                rank={null}
                cover={card.track.coverArt}
                title={card.track.title}
                sub={`${card.track.artist} · ${text.playsCount(card.track.plays)}`}
              />
            </>
          ) : null}
        </View>
      );
    case 'genres':
      return (
        <View style={styles.block}>
          <Heading>{text.genres}</Heading>
          {card.genres.map((g, i) => (
            <View key={g.name} style={styles.share}>
              <View style={styles.shareLine}>
                <Text variant={i === 0 ? 'title2' : 'headline'} numberOfLines={1} style={styles.flex}>
                  {g.name}
                </Text>
                <Text variant="headline" color={i === 0 ? 'accent' : 'textSecondary'}>
                  {Math.round(g.share * 100)} %
                </Text>
              </View>
              <View style={styles.track}>
                <View
                  style={[
                    styles.fill,
                    {width: `${Math.max(2, Math.round(g.share * 100))}%`},
                    i > 0 && styles.fillQuiet,
                  ]}
                />
              </View>
            </View>
          ))}
        </View>
      );
    case 'artistCard':
      return (
        <View style={styles.block}>
          <Heading>{text.topArtist}</Heading>
          <Feature
            cover={card.card.coverArt}
            round
            title={card.card.name}
            sub={text.firstPlayed(card.card.firstPlayedAt, tz)}
          />
          <View style={styles.grid}>
            <Small value={number(card.card.plays)} label={text.plays} />
            <Small value={text.daysCount(card.card.days)} label={text.days} />
            <Small value={text.minutesCount(card.card.minutes)} label={text.minutes} />
          </View>
          {card.card.topTrack ? (
            <Text variant="subhead" color="textSecondary" numberOfLines={2}>
              {text.favouriteSong} : <Text variant="subhead">{card.card.topTrack.title}</Text> (
              {text.playsCount(card.card.topTrack.plays)})
            </Text>
          ) : null}
        </View>
      );
    case 'topArtists':
      return <TopList heading={text.topArtists} items={card.artists.map(a => artistRow(a, text))} />;
    case 'topTracks':
      return <TopList heading={text.topTracks} items={card.tracks.map(t => trackRow(t, text))} />;
    case 'topAlbums':
      return (
        <TopList
          heading={text.topAlbums}
          items={card.albums.map(a => ({
            cover: a.coverArt,
            title: a.name,
            sub: [a.artist, a.tracks ? text.albumSongs(a.tracks) : text.playsCount(a.plays)].join(' · '),
          }))}
        />
      );
    case 'months': {
      const most = Math.max(1, ...card.months);
      const leaders = new Map(card.leaders.map(l => [l.month, l.artist.name]));
      const year = title.match(/\d{4}/)?.[0] ?? '';
      return (
        <View style={styles.block}>
          <Heading>{text.months}</Heading>
          {card.months.map((n, i) => {
            const period = `${year}-${String(i + 1).padStart(2, '0')}`;
            return (
              <View key={period} style={styles.monthRow}>
                <Text variant="footnote" color="textSecondary" style={styles.monthName}>
                  {text.month(period).slice(0, 4)}
                </Text>
                <View style={styles.monthBar}>
                  <View
                    style={[styles.fill, {width: `${Math.max(1, (n / most) * 100)}%`}, n !== most && styles.fillQuiet]}
                  />
                </View>
                <Text variant="footnote" numberOfLines={1} style={styles.monthLeader}>
                  {n > 0 ? leaders.get(period) ?? '' : ''}
                </Text>
              </View>
            );
          })}
        </View>
      );
    }
    case 'rhythm': {
      const most = Math.max(1, ...card.hours);
      return (
        <View style={styles.block}>
          <Heading>{text.rhythm}</Heading>
          {card.moment ? <Text variant="title1">{text.moment[card.moment]}</Text> : null}
          <View style={styles.hours}>
            {card.hours.map((n, h) => (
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
          {card.recordDay ? (
            <Text variant="body">{text.recordDay(card.recordDay.date, card.recordDay.plays)}</Text>
          ) : null}
          {card.change !== null ? (
            <Text variant="body" color="textSecondary">
              {text.change(card.change, kind)}
            </Text>
          ) : null}
        </View>
      );
    }
    case 'decades': {
      const total = card.decades.reduce((s, d) => s + d.plays, 0) || 1;
      const most = Math.max(...card.decades.map(d => d.plays));
      return (
        <View style={styles.block}>
          <Heading>{text.decades}</Heading>
          {card.decades.map(d => (
            <View key={d.decade} style={styles.share}>
              <View style={styles.shareLine}>
                <Text variant="headline">{`${d.decade}s`}</Text>
                <Text variant="headline" color={d.plays === most ? 'accent' : 'textSecondary'}>
                  {Math.round((d.plays / total) * 100)} %
                </Text>
              </View>
              <View style={styles.track}>
                <View
                  style={[
                    styles.fill,
                    {width: `${Math.max(2, (d.plays / total) * 100)}%`},
                    d.plays !== most && styles.fillQuiet,
                  ]}
                />
              </View>
            </View>
          ))}
        </View>
      );
    }
    case 'discoveries':
      return (
        <View style={styles.block}>
          <Heading>{text.discoveries}</Heading>
          <Big value={number(card.count)} label={text.newArtists(card.count).replace(/^\d+\s/, '')} accent />
          {card.artists.map((a, i) => (
            <Row
              key={`${a.id ?? a.name}`}
              rank={i + 1}
              cover={a.coverArt}
              round
              title={a.name}
              sub={text.playsCount(a.plays)}
            />
          ))}
        </View>
      );
    case 'summary':
      return <Summary stats={card.stats} title={title} text={text} number={number} />;
  }
}

function artistRow(a: StatsArtist, text: RecapText) {
  const sub = [text.playsCount(a.plays), a.days ? text.daysCount(a.days) : null].filter(Boolean).join(' · ');
  return {cover: a.coverArt, round: true, title: a.name, sub};
}

function trackRow(t: StatsTrack, text: RecapText) {
  return {
    cover: t.coverArt,
    title: t.title,
    sub: `${t.artist} · ${text.playsCount(t.plays)}`,
  };
}

type Item = {cover?: string; round?: boolean; title: string; sub: string};

function TopList({heading, items}: {heading: string; items: Item[]}) {
  return (
    <View style={styles.block}>
      <Heading>{heading}</Heading>
      {items.map((it, i) => (
        <Row key={`${it.title}-${i}`} rank={i + 1} {...it} />
      ))}
    </View>
  );
}

function Summary({
  stats,
  title,
  text,
  number,
}: {
  stats: ListeningStats;
  title: string;
  text: RecapText;
  number: (n: number) => string;
}) {
  return (
    <View style={styles.block}>
      <Text variant="title1">{title}</Text>
      <View style={styles.columns}>
        <View style={styles.column}>
          <Text variant="footnote" color="textSecondary">
            {text.topArtists}
          </Text>
          {stats.topArtists.slice(0, 5).map((a, i) => (
            <Text key={`${a.id ?? a.name}`} variant="subhead" numberOfLines={1}>
              {i + 1}. {a.name}
            </Text>
          ))}
        </View>
        <View style={styles.column}>
          <Text variant="footnote" color="textSecondary">
            {text.topTracks}
          </Text>
          {stats.topTracks.slice(0, 5).map((t, i) => (
            <Text key={`${t.id ?? t.title}-${i}`} variant="subhead" numberOfLines={1}>
              {i + 1}. {t.title}
            </Text>
          ))}
        </View>
      </View>
      <View style={styles.grid}>
        <Small value={number(stats.totals.minutes)} label={text.minutes} />
        {stats.topGenres[0] ? <Small value={stats.topGenres[0].name} label={text.topGenre} /> : null}
      </View>
      <Text variant="caption" color="textSecondary">
        Musonic
      </Text>
    </View>
  );
}

function Heading({children}: {children: React.ReactNode}) {
  return (
    <Text variant="headline" color="textSecondary" accessibilityRole="header">
      {children}
    </Text>
  );
}

function Big({value, label, accent}: {value: string; label: string; accent?: boolean}) {
  return (
    <View>
      <Text
        variant="largeTitle"
        color={accent ? 'accent' : 'textPrimary'}
        style={styles.big}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
      <Text variant="title3">{label}</Text>
    </View>
  );
}

function Small({value, label}: {value: string; label: string}) {
  return (
    <View style={styles.small}>
      <Text variant="title2" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text variant="footnote" color="textSecondary" numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

function Feature({cover, round, title, sub}: {cover?: string; round?: boolean; title: string; sub: string}) {
  return (
    <View style={styles.feature}>
      <Cover id={cover} size="card" round={round} />
      <Text variant="title1" numberOfLines={2} style={styles.centered}>
        {title}
      </Text>
      <Text variant="subhead" color="textSecondary" style={styles.centered}>
        {sub}
      </Text>
    </View>
  );
}

function Row({
  rank,
  cover,
  round,
  title,
  sub,
}: {
  rank: number | null;
  cover?: string;
  round?: boolean;
  title: string;
  sub: string;
}) {
  return (
    <View style={styles.row}>
      {rank !== null ? (
        <Text variant="headline" color={rank === 1 ? 'accent' : 'textSecondary'} style={styles.rank}>
          {rank}
        </Text>
      ) : null}
      <Cover id={cover} size="row" round={round} />
      <View style={styles.flex}>
        <Text variant="body" numberOfLines={1}>
          {title}
        </Text>
        <Text variant="footnote" color="textSecondary" numberOfLines={1}>
          {sub}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.l,
  },
  centered: {textAlign: 'center'},
  introSong: {alignItems: 'center', gap: spacing.s},
  block: {gap: spacing.m},
  big: {fontSize: 64, lineHeight: 72},
  grid: {flexDirection: 'row', flexWrap: 'wrap', gap: spacing.s},
  small: {
    flexGrow: 1,
    flexBasis: '45%',
    padding: 12,
    borderRadius: radii.tile,
    backgroundColor: colors.surface1,
    gap: 2,
  },
  feature: {alignItems: 'center', gap: spacing.s},
  row: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52},
  rank: {width: 22, textAlign: 'center'},
  flex: {flex: 1},
  share: {gap: 6},
  shareLine: {flexDirection: 'row', alignItems: 'baseline', gap: spacing.s},
  track: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.fill,
    overflow: 'hidden',
  },
  fill: {height: '100%', borderRadius: 4, backgroundColor: colors.accent},
  fillQuiet: {backgroundColor: colors.segmentThumb},
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    height: 22,
  },
  monthName: {width: 36},
  monthBar: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.fill,
    overflow: 'hidden',
  },
  monthLeader: {width: 110},
  hours: {flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: 3},
  hourSlot: {flex: 1, height: '100%', justifyContent: 'flex-end'},
  hourBar: {
    width: '100%',
    borderRadius: 2,
    backgroundColor: colors.segmentThumb,
  },
  hourPeak: {backgroundColor: colors.accent},
  hourScale: {flexDirection: 'row', justifyContent: 'space-between'},
  columns: {flexDirection: 'row', gap: spacing.m},
  column: {flex: 1, gap: 4},
});

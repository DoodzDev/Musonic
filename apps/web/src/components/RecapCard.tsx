/**
 * @file RecapCard.tsx
 * @description One card of a recap (ADR-038), as in the app: what `recapCards` decided to
 *   show, sober (ADR-010), the accent for the one figure that matters.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import type { ReactNode } from 'react';
import type { ListeningStats, RecapCard as Card, RecapKind, RecapText, StatsArtist, StatsTrack } from '@musonic/core';
import { lang } from '../i18n/index.ts';
import { Cover } from './Cover.tsx';

const number = (n: number) => n.toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-US');

type Props = { card: Card; kind: RecapKind; title: string; tz: string; text: RecapText };

export function RecapCard({ card, kind, title, tz, text }: Props) {
  switch (card.type) {
    case 'intro':
      return (
        <div className="recap-card recap-intro">
          <h2 className="recap-title">{title}</h2>
          {card.firstTrack && (
            <div className="recap-feature">
              <span className="muted">{text.firstSong}</span>
              <Cover coverArt={card.firstTrack.coverArt} size={150} />
              <strong className="recap-feature-title">{card.firstTrack.title}</strong>
              <span className="muted">{card.firstTrack.artist}</span>
              <span className="muted recap-note">{text.firstSongAt(card.firstTrack.at, tz)}</span>
            </div>
          )}
        </div>
      );
    case 'totals':
      return (
        <div className="recap-card">
          {kind === 'month' && <Heading>{title}</Heading>}
          <Big value={number(card.totals.minutes)} label={[text.minutes, text.hours(card.totals.minutes)].filter(Boolean).join(', ')} />
          <span className="muted recap-note">{text.minutesNote}</span>
          <div className="recap-grid">
            <Small value={number(card.totals.plays)} label={text.plays} />
            <Small value={number(card.totals.tracks)} label={text.tracks} />
            <Small value={number(card.totals.artists)} label={text.artists} />
            <Small value={number(card.totals.days)} label={text.days} />
          </div>
        </div>
      );
    case 'topOne':
      return (
        <div className="recap-card">
          <Heading>{text.artistOfMonth}</Heading>
          <Feature cover={card.artist.coverArt} round title={card.artist.name} sub={text.playsCount(card.artist.plays)} />
          {card.track && (
            <>
              <Heading>{text.trackOfMonth}</Heading>
              <Row cover={card.track.coverArt} title={card.track.title} sub={`${card.track.artist} · ${text.playsCount(card.track.plays)}`} />
            </>
          )}
        </div>
      );
    case 'genres':
      return (
        <div className="recap-card">
          <Heading>{text.genres}</Heading>
          {card.genres.map((g, i) => (
            <Bar key={g.name} label={g.name} share={g.share} strong={i === 0} />
          ))}
        </div>
      );
    case 'artistCard':
      return (
        <div className="recap-card">
          <Heading>{text.topArtist}</Heading>
          <Feature cover={card.card.coverArt} round title={card.card.name} sub={text.firstPlayed(card.card.firstPlayedAt, tz)} />
          <div className="recap-grid">
            <Small value={number(card.card.plays)} label={text.plays} />
            <Small value={text.daysCount(card.card.days)} label={text.days} />
            <Small value={text.minutesCount(card.card.minutes)} label={text.minutes} />
          </div>
          {card.card.topTrack && (
            <span className="muted">
              {text.favouriteSong} : <strong className="recap-strong">{card.card.topTrack.title}</strong> ({text.playsCount(card.card.topTrack.plays)})
            </span>
          )}
        </div>
      );
    case 'topArtists':
      return <TopList heading={text.topArtists} items={card.artists.map((a) => artistRow(a, text))} />;
    case 'topTracks':
      return <TopList heading={text.topTracks} items={card.tracks.map((t) => trackRow(t, text))} />;
    case 'topAlbums':
      return (
        <TopList
          heading={text.topAlbums}
          items={card.albums.map((a) => ({ cover: a.coverArt, title: a.name, sub: [a.artist, a.tracks ? text.albumSongs(a.tracks) : text.playsCount(a.plays)].join(' · ') }))}
        />
      );
    case 'months': {
      const most = Math.max(1, ...card.months);
      const leaders = new Map(card.leaders.map((l) => [l.month, l.artist.name]));
      const year = title.match(/\d{4}/)?.[0] ?? '';
      return (
        <div className="recap-card">
          <Heading>{text.months}</Heading>
          {card.months.map((n, i) => {
            const period = `${year}-${String(i + 1).padStart(2, '0')}`;
            return (
              <div key={period} className="recap-month">
                <span className="muted">{text.month(period).slice(0, 4)}</span>
                <span className="recap-track"><span className={n === most ? 'recap-fill' : 'recap-fill is-quiet'} style={{ width: `${Math.max(1, (n / most) * 100)}%` }} /></span>
                <span className="recap-month-leader">{n > 0 ? (leaders.get(period) ?? '') : ''}</span>
              </div>
            );
          })}
        </div>
      );
    }
    case 'rhythm': {
      const most = Math.max(1, ...card.hours);
      return (
        <div className="recap-card">
          <Heading>{text.rhythm}</Heading>
          {card.moment && <strong className="recap-title-2">{text.moment[card.moment]}</strong>}
          <div className="stats-hours recap-hours" aria-hidden="true">
            {card.hours.map((n, h) => (
              <div key={h} className="stats-hour"><div className={n === most ? 'is-peak' : ''} style={{ height: `${Math.max(3, (n / most) * 100)}%` }} /></div>
            ))}
          </div>
          <div className="stats-hour-scale muted">{['0 h', '6 h', '12 h', '18 h', '23 h'].map((l) => <span key={l}>{l}</span>)}</div>
          {card.recordDay && <span>{text.recordDay(card.recordDay.date, card.recordDay.plays)}</span>}
          {card.change !== null && <span className="muted">{text.change(card.change, kind)}</span>}
        </div>
      );
    }
    case 'decades': {
      const total = card.decades.reduce((s, d) => s + d.plays, 0) || 1;
      const most = Math.max(...card.decades.map((d) => d.plays));
      return (
        <div className="recap-card">
          <Heading>{text.decades}</Heading>
          {card.decades.map((d) => <Bar key={d.decade} label={`${d.decade}s`} share={d.plays / total} strong={d.plays === most} />)}
        </div>
      );
    }
    case 'discoveries':
      return (
        <div className="recap-card">
          <Heading>{text.discoveries}</Heading>
          <Big value={number(card.count)} label={text.newArtists(card.count).replace(/^\d+\s/, '')} />
          {card.artists.map((a, i) => (
            <Row key={a.id ?? a.name} rank={i + 1} cover={a.coverArt} round title={a.name} sub={text.playsCount(a.plays)} />
          ))}
        </div>
      );
    case 'summary':
      return <Summary stats={card.stats} title={title} text={text} />;
  }
}

function artistRow(a: StatsArtist, text: RecapText): Item {
  return { cover: a.coverArt, round: true, title: a.name, sub: [text.playsCount(a.plays), a.days ? text.daysCount(a.days) : null].filter(Boolean).join(' · ') };
}

function trackRow(t: StatsTrack, text: RecapText): Item {
  return { cover: t.coverArt, title: t.title, sub: `${t.artist} · ${text.playsCount(t.plays)}` };
}

type Item = { cover?: string; round?: boolean; title: string; sub: string };

function TopList({ heading, items }: { heading: string; items: Item[] }) {
  return (
    <div className="recap-card">
      <Heading>{heading}</Heading>
      {items.map((it, i) => <Row key={`${it.title}-${i}`} rank={i + 1} {...it} />)}
    </div>
  );
}

function Summary({ stats, title, text }: { stats: ListeningStats; title: string; text: RecapText }) {
  return (
    <div className="recap-card">
      <h2 className="recap-title-2">{title}</h2>
      <div className="recap-columns">
        <div>
          <span className="muted recap-note">{text.topArtists}</span>
          <ol>{stats.topArtists.slice(0, 5).map((a) => <li key={a.id ?? a.name}>{a.name}</li>)}</ol>
        </div>
        <div>
          <span className="muted recap-note">{text.topTracks}</span>
          <ol>{stats.topTracks.slice(0, 5).map((t, i) => <li key={`${t.id ?? t.title}-${i}`}>{t.title}</li>)}</ol>
        </div>
      </div>
      <div className="recap-grid">
        <Small value={number(stats.totals.minutes)} label={text.minutes} />
        {stats.topGenres[0] && <Small value={stats.topGenres[0].name} label={text.topGenre} />}
      </div>
      <span className="muted recap-brand">Musonic</span>
    </div>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="recap-heading">{children}</h3>;
}

function Big({ value, label }: { value: string; label: string }) {
  return (
    <div className="recap-big">
      <span className="recap-big-value">{value}</span>
      <span className="recap-big-label">{label}</span>
    </div>
  );
}

function Small({ value, label }: { value: string; label: string }) {
  return (
    <div className="stats-figure">
      <span className="stats-figure-value">{value}</span>
      <span className="stats-figure-label">{label}</span>
    </div>
  );
}

function Feature({ cover, round, title, sub }: { cover?: string; round?: boolean; title: string; sub: string }) {
  return (
    <div className="recap-feature">
      <Cover coverArt={cover} size={150} round={round} />
      <strong className="recap-feature-title">{title}</strong>
      <span className="muted">{sub}</span>
    </div>
  );
}

function Row({ rank, cover, round, title, sub }: Item & { rank?: number }) {
  return (
    <div className="stats-row">
      {rank !== undefined && <span className={rank === 1 ? 'stats-rank recap-first' : 'stats-rank'}>{rank}</span>}
      <Cover coverArt={cover} size={48} round={round} />
      <span className="item-text">
        <span className="item-title">{title}</span>
        <span className="item-sub">{sub}</span>
      </span>
    </div>
  );
}

function Bar({ label, share, strong }: { label: string; share: number; strong: boolean }) {
  const pct = Math.round(share * 100);
  return (
    <div className="stats-share">
      <div className="stats-share-line"><strong className={strong ? 'recap-strong' : ''}>{label}</strong><span className={strong ? 'recap-accent' : 'muted'}>{pct} %</span></div>
      <div className="stats-track"><div className={strong ? 'stats-fill' : 'stats-fill is-quiet'} style={{ width: `${Math.max(2, Math.min(100, pct))}%` }} /></div>
    </div>
  );
}

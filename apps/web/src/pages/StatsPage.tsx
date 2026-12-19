/**
 * @file StatsPage.tsx
 * @description Listening statistics of the account (ADR-038, issue #28), as in the app: a
 *   month, a year or all time, moved back and forth between the first play and today,
 *   counted by the server in the browser's time zone. Key figures, top artists, songs,
 *   albums and genres, the hours one listens, decades, discoveries, and the recap of the
 *   period when it is ready.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { Icon } from '@musonic/icons';
import {
  canShift,
  currentPeriod,
  listeningMoment,
  localTimeZone,
  periodLabel,
  shiftPeriod,
  type ListeningStats,
  type PeriodKind,
} from '@musonic/core';
import { recapText } from '@musonic/core';
import { Cover } from '../components/Cover.tsx';
import { useApp } from '../context/AppContext.tsx';
import { lang, tr } from '../i18n/index.ts';
import { useSetPageTitle } from '../lib/pageTitle.ts';
import { useAccountRecaps } from '../lib/recaps.ts';

const t = tr.stats;
/** Rows shown in each top list. */
const SHOWN = 5;
const numberLocale = lang === 'fr' ? 'fr-FR' : 'en-US';
const number = (n: number) => n.toLocaleString(numberLocale);

export function StatsPage() {
  const { client } = useApp();
  const navigate = useNavigate();
  const tz = useMemo(() => localTimeZone(), []);
  // Read once: the bounds of the picker do not move while the page is open.
  const [now] = useState(() => Date.now());
  const { recaps } = useAccountRecaps();
  const [kind, setKind] = useState<PeriodKind>('month');
  const [period, setPeriod] = useState(() => currentPeriod('month', now, tz));
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; stats: ListeningStats | null; failed: boolean } | null>(null);
  const [historyStart, setHistoryStart] = useState<number | null>(null);
  const key = `${period}#${attempt}`;
  useSetPageTitle(t.title);

  useEffect(() => {
    let live = true;
    client
      .getListeningStats(period)
      .then((s) => {
        if (!live) return;
        setResult({ key, stats: s, failed: !s });
        if (s) setHistoryStart(s.historyStart);
      })
      .catch(() => live && setResult({ key, stats: null, failed: true }));
    return () => {
      live = false;
    };
  }, [client, period, key]);

  const loading = result?.key !== key;
  const stats = result?.stats ?? null;
  const state = loading ? 'loading' : result?.failed ? 'failed' : 'ready';
  const choose = (next: PeriodKind) => {
    setKind(next);
    setPeriod(currentPeriod(next, now, tz));
  };
  const back = canShift(period, -1, historyStart, now, tz);
  const forth = canShift(period, 1, historyStart, now, tz);
  const recap = recaps.find((r) => r.period === period);

  let body: ReactNode;
  if (state === 'loading' && !stats) body = <p className="muted">{tr.page.loading}</p>;
  else if (state === 'failed')
    body = (
      <div className="stats-empty">
        <p>{t.error}</p>
        <button type="button" className="btn-tinted" onClick={() => setAttempt((a) => a + 1)}>{t.retry}</button>
      </div>
    );
  else if (!stats || stats.totals.plays === 0)
    body = (
      <div className="stats-empty">
        <p className="stats-empty-title">{t.empty}</p>
        <p className="muted">{t.emptyHint}</p>
      </div>
    );
  else body = <StatsBody stats={stats} recap={recap ? () => navigate(`/recap/${recap.period}`) : null} />;

  return (
    <div className="page stats-page">
      <h1 className="page-title">{t.title}</h1>
      <p className="muted stats-beta">{t.beta}</p>
      <div className="stats-picker">
        <div className="chips" role="tablist">
          {(['month', 'year', 'all'] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={kind === k} className={kind === k ? 'chip is-on' : 'chip'} onClick={() => choose(k)}>
              {t[k]}
            </button>
          ))}
        </div>
        {kind !== 'all' && (
          <div className="stats-stepper">
            <button type="button" className="icon-btn" disabled={!back} onClick={() => setPeriod((p) => shiftPeriod(p, -1))} aria-label={t.previous} title={t.previous}>
              <span className="flip"><Icon name="chevron-right" size={18} /></span>
            </button>
            <span className="stats-period">{periodLabel(period, lang)}</span>
            <button type="button" className="icon-btn" disabled={!forth} onClick={() => setPeriod((p) => shiftPeriod(p, 1))} aria-label={t.next} title={t.next}>
              <Icon name="chevron-right" size={18} />
            </button>
          </div>
        )}
      </div>
      <div className={state === 'loading' && stats ? 'stats-body is-dim' : 'stats-body'}>{body}</div>
    </div>
  );
}

function StatsBody({ stats, recap }: { stats: ListeningStats; recap: (() => void) | null }) {
  const moment = listeningMoment(stats.hours);
  const since =
    stats.historyStart !== null && stats.historyStart > stats.from
      ? new Date(stats.historyStart).toLocaleDateString(numberLocale, { day: 'numeric', month: 'long', year: 'numeric' })
      : null;
  const decadeTotal = stats.decades.reduce((s, d) => s + d.plays, 0);

  return (
    <>
      <div className="stats-figures">
        <Figure value={number(stats.totals.minutes)} label={t.minutes} note={recapText(lang).hoursShort(stats.totals.minutes)} />
        <Figure value={number(stats.totals.plays)} label={t.plays} />
        <Figure value={number(stats.totals.artists)} label={t.artists} />
      </div>
      {since && <p className="muted stats-since">{t.since(since)}</p>}
      {recap && <button type="button" className="btn-primary stats-recap" onClick={recap}>{t.seeRecap}</button>}

      <div className="stats-grid">
        <Section title={t.topArtists}>
          {stats.topArtists.slice(0, SHOWN).map((a, i) => (
            <Row key={a.id ?? a.name} rank={i + 1} cover={a.coverArt} round title={a.name} sub={t.playsCount(a.plays)} to={a.id ? `/artist/${a.id}` : undefined} />
          ))}
        </Section>
        <Section title={t.topTracks}>
          {stats.topTracks.slice(0, SHOWN).map((s, i) => (
            <Row key={`${s.id ?? s.title}-${i}`} rank={i + 1} cover={s.coverArt} title={s.title} sub={`${s.artist} · ${t.playsCount(s.plays)}`} to={s.albumId ? `/album/${s.albumId}` : undefined} />
          ))}
        </Section>
        {stats.topAlbums.length > 0 && (
          <Section title={t.topAlbums}>
            {stats.topAlbums.slice(0, SHOWN).map((a, i) => (
              <Row key={`${a.id ?? a.name}-${i}`} rank={i + 1} cover={a.coverArt} title={a.name} sub={`${a.artist} · ${t.playsCount(a.plays)}`} to={a.id ? `/album/${a.id}` : undefined} />
            ))}
          </Section>
        )}
        {stats.topGenres.length > 0 && (
          <Section title={t.genres}>
            {stats.topGenres.map((g) => <ShareBar key={g.name} label={g.name} share={g.share} />)}
          </Section>
        )}
        <Section title={t.hours} sub={moment ? t.moment[moment] : undefined}>
          <HourBars hours={stats.hours} />
        </Section>
        {decadeTotal > 0 && (
          <Section title={t.decades} sub={stats.unknownYearShare > 0.2 ? t.unknownYears(Math.round(stats.unknownYearShare * 100)) : undefined}>
            {stats.decades.map((d) => <ShareBar key={d.decade} label={`${d.decade}s`} share={d.plays / decadeTotal} />)}
          </Section>
        )}
        {stats.discoveries.count > 0 && (
          <Section title={t.discoveries} sub={t.discovered(stats.discoveries.count)}>
            {stats.discoveries.artists.map((a, i) => (
              <Row key={a.id ?? a.name} rank={i + 1} cover={a.coverArt} round title={a.name} sub={t.playsCount(a.plays)} to={a.id ? `/artist/${a.id}` : undefined} />
            ))}
          </Section>
        )}
      </div>
    </>
  );
}

function Figure({ value, label, note }: { value: string; label: string; note?: string }) {
  return (
    <div className="stats-figure">
      <span className="stats-figure-value">{value}</span>
      <span className="stats-figure-label">{label}</span>
      {note && <span className="stats-figure-label">{note}</span>}
    </div>
  );
}

function Section({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="stats-section">
      <header>
        <h2>{title}</h2>
        {sub && <p className="muted">{sub}</p>}
      </header>
      {children}
    </section>
  );
}

type RowProps = { rank: number; cover?: string; round?: boolean; title: string; sub: string; to?: string };

function Row({ rank, cover, round, title, sub, to }: RowProps) {
  const inner = (
    <>
      <span className="stats-rank">{rank}</span>
      <Cover coverArt={cover} size={48} round={round} />
      <span className="item-text">
        <span className="item-title">{title}</span>
        <span className="item-sub">{sub}</span>
      </span>
    </>
  );
  return to ? <Link to={to} className="stats-row">{inner}</Link> : <div className="stats-row">{inner}</div>;
}

function ShareBar({ label, share }: { label: string; share: number }) {
  const pct = Math.round(share * 100);
  return (
    <div className="stats-share">
      <div className="stats-share-line"><span>{label}</span><span className="muted">{pct} %</span></div>
      <div className="stats-track"><div className="stats-fill" style={{ width: `${Math.max(2, Math.min(100, pct))}%` }} /></div>
    </div>
  );
}

/** 24 bars, one per local hour; the busiest in the accent colour. */
function HourBars({ hours }: { hours: number[] }) {
  const most = Math.max(1, ...hours);
  return (
    <div>
      <div className="stats-hours" aria-hidden="true">
        {hours.map((n, h) => (
          <div key={h} className="stats-hour"><div className={n === most ? 'is-peak' : ''} style={{ height: `${Math.max(3, (n / most) * 100)}%` }} /></div>
        ))}
      </div>
      <div className="stats-hour-scale muted">{['0 h', '6 h', '12 h', '18 h', '23 h'].map((l) => <span key={l}>{l}</span>)}</div>
    </div>
  );
}

/**
 * @file Layout.tsx
 * @description Frame of the console: the menu on the left, the event bar at the top (live
 *   rates, listeners, imports, CPU and memory, alarms), the page. Plain text, no badges.
 * @author DoodzProg
 * @version 0.2.0
 * @license CC-BY-NC-4.0
 */

import { useState, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { Icon, type IconName } from '@musonic/icons';
import type { Me } from '../App.tsx';
import { bytes, rate, uptime } from '../format.ts';
import { alertText } from '../alerts.ts';
import { t } from '../i18n/index.ts';
import { StatusProvider } from '../status.tsx';
import { useStatus } from '../useStatus.ts';
import { UpdateBubble } from './UpdateBubble.tsx';

const n = t.nav;
/** Path, label, icon, and its filled form for the current place (when the artwork has one). */
const NAV: { title?: string; items: [string, string, IconName, IconName?][] }[] = [
  { items: [['/', n.dashboard, 'home', 'home-filled']] },
  { title: n.people, items: [['/accounts', n.accounts, 'person', 'person-filled'], ['/security', n.security, 'lock']] },
  { title: n.music, items: [['/library', n.library, 'library', 'library-filled'], ['/imports', n.imports, 'download'], ['/extensions', n.extensions, 'sparkle'], ['/playback', n.playback, 'play']] },
  { title: n.server, items: [['/data', n.data, 'grid'], ['/settings', n.settings, 'faders'], ['/activity', n.activity, 'clock'], ['/journal', n.journal, 'list']] },
];

export function Layout({ me, onSignOut, children }: { me: Me; onSignOut: () => void; children: ReactNode }) {
  return (
    <StatusProvider>
      <Frame me={me} onSignOut={onSignOut}>{children}</Frame>
    </StatusProvider>
  );
}

function Frame({ me, onSignOut, children }: { me: Me; onSignOut: () => void; children: ReactNode }) {
  const status = useStatus();
  const live = status?.live;
  const alarms = status?.alerts ?? [];
  // Narrow screens: the menu is folded, else it hides every page.
  const [menu, setMenu] = useState(false);

  return (
    <div className="app">
      <UpdateBubble />
      <aside className={'side' + (menu ? ' is-open' : '')}>
        <div className="brand">
          <Icon name="logo" size={30} />
          <div>
            <b>Musonic Server</b>
            <small>{location.host} · {status?.version ?? '…'}</small>
          </div>
          <button type="button" className="btn ghost menu-btn" aria-expanded={menu} aria-controls="menu" onClick={() => setMenu((m) => !m)}>
            <Icon name="list" size={18} /> {n.menu}
          </button>
        </div>
        <nav className="nav" id="menu" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setMenu(false); }}>
          {NAV.map((group, i) => (
            <div key={i}>
              {group.title && <div className="nav-title">{group.title}</div>}
              {group.items.map(([to, label, icon, filled]) => (
                <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'on' : '')}>
                  {({ isActive }) => (
                    <>
                      <Icon name={isActive && filled ? filled : icon} size={18} className="ico" />
                      {label}
                      {to === '/' && alarms.length > 0 && <span className="count">{alarms.length}</span>}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="me">
          <div className="avatar">{me.username.slice(0, 1).toUpperCase()}</div>
          <div>
            <b className="small">{me.username}</b>
            <div className="muted small">{t.common.admin}</div>
          </div>
          <button type="button" className="btn ghost sm" style={{ marginLeft: 'auto' }} title={t.nav.signOut} onClick={onSignOut}>
            <Icon name="logout" size={16} />
          </button>
        </div>
      </aside>
      <main className="main">
        <div className="ticker" role="status" aria-label={t.ticker.label}>
          <span className={'m' + (status === null ? ' down' : '')}>{status ? t.ticker.online(uptime(live?.uptimeSecs ?? 0)) : status === null ? t.ticker.offline : '…'}</span>
          {live && (
            <>
              <span className="sep" />
              {/* Each figure in a box of fixed width: the bar does not move when they change. */}
              <Link to="/data" className="m"><Icon name="download-arrow" size={14} /> {t.ticker.received} <b className="w-rate">{rate(live.rxBytesPerSec)}</b></Link>
              <Link to="/data" className="m"><Icon name="upload-arrow" size={14} /> {t.ticker.sent} <b className="w-rate">{rate(live.txBytesPerSec)}</b></Link>
              <Link to="/activity#now" className="m"><Icon name="now-playing" size={14} /> <b className="w-count">{status.nowPlaying.length}</b> {t.ticker.listening}</Link>
              <Link to="/imports" className="m"><Icon name="download" size={14} /> <b className="w-count">{status.imports.running + status.imports.pending}</b> {t.ticker.imports}</Link>
              <Link to="/data#cpu" className="m">CPU <b className="w-cpu">{Math.round(live.cpuPercent)} %</b></Link>
              <Link to="/data#cpu" className="m">RAM <b className="w-ram">{bytes(live.memoryBytes)}</b></Link>
            </>
          )}
          {alarms.map((a, i) => (
            <Link key={a.kind} to="/" className={'alarm' + (a.level === 'error' ? '' : ' w') + (i === 0 ? ' first' : '')} title={alertText(a)[1]}><Icon name="alert-triangle" size={14} />{alertText(a)[0]}</Link>
          ))}
        </div>
        <div className="page">{children}</div>
      </main>
    </div>
  );
}

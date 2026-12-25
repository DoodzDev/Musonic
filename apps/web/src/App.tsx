/**
 * @file App.tsx
 * @description Web client shell: login gate, routes, sidebar, right panel (queue or lyrics),
 *   player bar, full-screen player and floating mini player; on a phone, the Dock
 *   (tabs and mini player) replaces the sidebar, the side panel and the player bar. Logging out revokes the
 *   device key; an account the server refuses goes back to the login form, which says why.
 * @author DoodzProg
 * @version 0.8.0
 * @license CC-BY-NC-4.0
 */

import { usePageTitle } from './lib/pageTitle.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { MemoryCache, revokeDeviceKey, SubsonicClient, type AuthProblemReason, type SubsonicSession } from '@musonic/core';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { FullPlayer } from './components/FullPlayer.tsx';
import { LoginScreen } from './components/LoginScreen.tsx';
import { MiniPlayer } from './components/MiniPlayer.tsx';
import { PageMenu } from './components/PageMenu.tsx';
import { PhoneDock } from './components/PhoneDock.tsx';
import { PlayerBar } from './components/PlayerBar.tsx';
import { ProfileMenu } from './components/ProfileMenu.tsx';
import { BackArrowIcon } from './components/icons/BackArrowIcon.tsx';
import { ResizeHandle } from './components/ResizeHandle.tsx';
import { LyricsPanel } from './components/LyricsPanel.tsx';
import { QueuePanel } from './components/QueuePanel.tsx';
import { UpdateBubble } from './components/UpdateBubble.tsx';
import { ToastHost } from './components/Toast.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { AppContext, type AppContextValue } from './context/AppContext.tsx';
import { useIsPhone } from './hooks/useIsPhone.ts';
import { usePanelWidth } from './hooks/usePanelWidth.ts';
import { useScrollMemory } from './hooks/useScrollMemory.ts';
import { tr } from './i18n/index.ts';
import { START_PATHS, startTab } from './player/prefs.ts';
import { clearSession, loadSession, saveSession, transportBaseUrl, transportSession, forgetAccount, loadAccounts, sameAccount } from './lib/session.ts';
import { AlbumPage } from './pages/AlbumPage.tsx';
import { ArtistPage } from './pages/ArtistPage.tsx';
import { PodcastPage } from './pages/PodcastPage.tsx';
import { StatsPage } from './pages/StatsPage.tsx';
import { RecapPage } from './pages/RecapPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { GenrePage } from './pages/GenrePage.tsx';
import { LibraryPage } from './pages/LibraryPage.tsx';
import { MixPage } from './pages/MixPage.tsx';
import { MyMusicPage } from './pages/MyMusicPage.tsx';
import { LikedPage } from './pages/LikedPage.tsx';
import { RecommendationsPage } from './pages/RecommendationsPage.tsx';
import { PlaylistPage } from './pages/PlaylistPage.tsx';
import { SearchPage } from './pages/SearchPage.tsx';
import { AudioEngine } from './player/AudioEngine.tsx';
import { ConnectProvider } from './player/connect.tsx';
import { RemoteControl } from './player/RemoteControl.tsx';
import { PlayerContext, usePlayer } from './player/PlayerContext.tsx';
import { useMiniPlayerWindow } from './player/useMiniPlayerWindow.ts';
import { usePlaybackEngine } from './player/usePlaybackEngine.ts';

/** Tab roots: on a phone they show the avatar and the gear; every other page a Back button, as in the app. */
const ROOT_TITLES: Record<string, string> = { '/': tr.home.title, '/search': tr.search.title, '/library': tr.library.title };
const ROOT_PATHS = new Set(Object.keys(ROOT_TITLES));

/** Round Back button of the phone's detail pages (the app's glass button). */
function PhoneBackButton() {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      className="glass-round-btn"
      onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/'))}
      aria-label={tr.contextMenu.back}
      title={tr.contextMenu.back}>
      <BackArrowIcon size={20} />
    </button>
  );
}

function Shell() {
  const mainRef = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const { panel, current } = usePlayer();
  const [full, setFull] = useState(false);
  const phone = useIsPhone();
  const mini = useMiniPlayerWindow();
  const sideWidth = usePanelWidth('musonic.sideWidth', { initial: 248, min: 200, max: 440 });
  const queueWidth = usePanelWidth('musonic.queueWidth', { initial: 320, min: 260, max: 600 });
  const toggleMini = mini.supported ? () => (mini.win ? mini.close() : void mini.open()) : null;
  useScrollMemory(mainRef);
  // Computer: the avatar floats over the page and steps aside once it scrolls, so it never hides a row.
  // Phone: the bar stays and gets its backdrop and title once the large title (~60 px) is gone.
  const pageTitle = usePageTitle();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    // A detail page: once its large title (the h1 under the cover) is under the bar.
    const limit = () => {
      if (!phone) return 24;
      if (ROOT_PATHS.has(pathname)) return 60;
      const h1 = el.querySelector('.page h1');
      return h1 ? h1.getBoundingClientRect().bottom - el.getBoundingClientRect().top + el.scrollTop - 48 : 60;
    };
    const onScroll = () => setScrolled(el.scrollTop > limit());
    onScroll();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [phone, pathname]);
  return (
    <AudioEngine>
      <ConnectProvider>
      <div className={'app' + (phone ? ' is-phone' : '') + (phone && current ? ' has-mini' : '')}>
        <div className="app-body">
          {!phone && (
            <>
              <aside className="side-panel" style={{ width: sideWidth.width }}>
                <ErrorBoundary fallback={null} resetOn={pathname}><Sidebar /></ErrorBoundary>
              </aside>
              <ResizeHandle panel={sideWidth} side="left" label={tr.layout.resize} />
            </>
          )}
          <div className="main-wrap">
            <div className={'top-actions' + (scrolled ? ' is-scrolled' : '')}>
              {phone && !ROOT_PATHS.has(pathname) ? <PhoneBackButton /> : <ProfileMenu />}
              {/* Phone: the page's title comes into the bar once its large title has scrolled away. */}
              {phone && ROOT_PATHS.has(pathname) && <span className="top-title" aria-hidden="true">{ROOT_TITLES[pathname]}</span>}
              {phone && !ROOT_PATHS.has(pathname) && pageTitle && <span className="top-title is-centered" aria-hidden="true">{pageTitle}</span>}
            </div>
            <main className="main-panel" ref={mainRef}>
              <ErrorBoundary resetOn={pathname}>
                <Routes>
                  <Route path="/" element={<StartPage />} />
                  <Route path="/search" element={<SearchPage />} />
                  <Route path="/library" element={<LibraryPage />} />
                  <Route path="/my-music" element={<MyMusicPage />} />
                  <Route path="/genre/:name" element={<GenrePage />} />
                  <Route path="/mix/:genre" element={<MixPage />} />
                  <Route path="/liked" element={<LikedPage />} />
                  <Route path="/liked/recommendations" element={<RecommendationsPage />} />
                  <Route path="/playlist/:id" element={<PlaylistPage />} />
                  <Route path="/album/:id" element={<AlbumPage />} />
                  <Route path="/artist/:id" element={<ArtistPage />} />
                  <Route path="/podcast/:id" element={<PodcastPage />} />
                  <Route path="/stats" element={<StatsPage />} />
                  <Route path="/recap/:period" element={<RecapPage />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </ErrorBoundary>
            </main>
          </div>
          {panel && !phone && <ResizeHandle panel={queueWidth} side="right" label={tr.layout.resize} />}
          {panel && !phone && (
            <aside className="queue-panel" style={{ width: queueWidth.width }}>
              <ErrorBoundary fallback={null} resetOn={panel}>{panel === 'queue' ? <QueuePanel /> : <LyricsPanel />}</ErrorBoundary>
            </aside>
          )}
        </div>
        <ToastHost />
        <UpdateBubble />
        <PageMenu />
        <RemoteControl>
          <ErrorBoundary fallback={null} resetOn={current}>
            {phone ? (
              <PhoneDock onExpand={() => setFull(true)} />
            ) : (
              <PlayerBar onExpand={() => setFull(true)} onToggleMini={toggleMini} miniOpen={!!mini.win} />
            )}
          </ErrorBoundary>
          <ErrorBoundary fallback={null} resetOn={current}>
            {full && current && <FullPlayer onClose={() => setFull(false)} onToggleMini={toggleMini} miniOpen={!!mini.win} />}
          </ErrorBoundary>
        </RemoteControl>
      </div>
      {mini.win && createPortal(<MiniPlayer win={mini.win} />, mini.win.document.body)}
      </ConnectProvider>
    </AudioEngine>
  );
}

/** Opened on "/" right after launch: the start tab chosen in the settings (as in the app); Home
 *  every other time. */
let launched = false;
function StartPage() {
  const first = !launched;
  // After the render (twice in development): every render of this launch sees `first`.
  useEffect(() => {
    launched = true;
  }, []);
  const tab = startTab.get();
  if (first && tab !== 'home') return <Navigate to={START_PATHS[tab]} replace />;
  return <HomePage />;
}

export default function App() {
  const [session, setSession] = useState<SubsonicSession | null>(loadSession);
  // Why the last account was refused, for the login form.
  const [refused, setRefused] = useState<{ reason: AuthProblemReason; username: string } | null>(null);
  /** "Add an account": the sign-in form over the current account. */
  const [adding, setAdding] = useState(false);

  const app = useMemo<AppContextValue | null>(() => {
    if (!session) return null;
    return {
      session,
      client: new SubsonicClient(transportSession(session), undefined, {
        onAuthProblem: (reason) => {
          clearSession();
          forgetAccount(session);
          setRefused({ reason, username: session.username });
          setSession(null);
        },
      }),
      cache: new MemoryCache(),
      logout: () => {
        void revokeDeviceKey(session, { transportUrl: transportBaseUrl(session.baseUrl) });
        clearSession();
        forgetAccount(session);
        // Another account is still signed in: it takes over, as in the app.
        const next = loadAccounts()[0];
        if (next) saveSession(next.session, next.remember);
        setSession(next?.session ?? null);
      },
      accounts: loadAccounts()
        .map((a) => a.session)
        .filter((a) => !sameAccount(a, session)),
      switchAccount: (account) => {
        const saved = loadAccounts().find((a) => sameAccount(a.session, account));
        if (!saved) return;
        saveSession(saved.session, saved.remember);
        setSession(saved.session);
      },
      addAccount: () => setAdding(true),
    };
  }, [session]);

  const player = usePlaybackEngine(app?.client ?? null);
  const { reset } = player;
  // A new account (or a logout) never sees the previous one's queue.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => reset(), [session?.username, session?.baseUrl]);

  if (!app || adding) {
    return (
      <LoginScreen
        refused={adding ? null : refused}
        onCancel={adding ? () => setAdding(false) : undefined}
        onLogin={(next, remember) => {
          saveSession(next, remember);
          setRefused(null);
          setAdding(false);
          setSession(next);
        }}
      />
    );
  }

  return (
    <AppContext.Provider value={app}>
      <PlayerContext.Provider value={player}>
        <Shell />
      </PlayerContext.Provider>
    </AppContext.Provider>
  );
}

import { useRef, useEffect, useState, useCallback, lazy, Suspense } from 'react';
import { NavProvider, useNav } from './nav';
import { PlayerProvider, usePlayer } from './player';
import { RoomProvider } from './room';
import { useLyrics } from './useLyrics';
import { IconRail } from './components/IconRail';
import { BottomNav } from './components/BottomNav';
import { TopBar } from './components/TopBar';
import { PlayerBar } from './components/PlayerBar';
import { InstallPrompt } from './components/InstallPrompt';
import { PWAInstallProvider } from './pwaInstall';
import { NoticeModal } from './components/NoticeModal';
import { SongMenuHost } from './components/SongMenu';
import { flyArt, MINI_ART, NP_ART } from './flyArt';
import { VibifyLogo } from './components/VibifyLogo';
import { useIsLoggedIn, useAuthReady } from './auth';
import { loadLikesFromServer } from './likes';
import { loadHistoryFromServer } from './history';

// ─── Lazy-loaded views ────────────────────────────────────────────────────────
// Each view is only downloaded when first navigated to, keeping the initial
// JS bundle small and first-paint fast.
const HomeView       = lazy(() => import('./views/HomeView').then(m => ({ default: m.HomeView })));
const SearchView     = lazy(() => import('./views/SearchView').then(m => ({ default: m.SearchView })));
const LibraryView    = lazy(() => import('./views/LibraryView').then(m => ({ default: m.LibraryView })));
const PlaylistsView  = lazy(() => import('./views/PlaylistsView').then(m => ({ default: m.PlaylistsView })));
const CollectionView = lazy(() => import('./views/CollectionView').then(m => ({ default: m.CollectionView })));
const PlaylistView   = lazy(() => import('./views/PlaylistView').then(m => ({ default: m.PlaylistView })));
const RoomView       = lazy(() => import('./views/RoomView').then(m => ({ default: m.RoomView })));
const NowPlayingView = lazy(() => import('./views/NowPlayingView').then(m => ({ default: m.NowPlayingView })));
const AccountView    = lazy(() => import('./views/AccountView').then(m => ({ default: m.AccountView })));
const SettingsView   = lazy(() => import('./views/SettingsView').then(m => ({ default: m.SettingsView })));
const LoginView      = lazy(() => import('./views/LoginView').then(m => ({ default: m.LoginView })));

// Minimal inline fallback — just a dark screen, no spinner flash for fast loads
function ViewFallback() {
  return <div className="h-full w-full bg-ink-950" />;
}

// ─── Background lyrics prefetcher ────────────────────────────────────────────
// Mounted inside PlayerProvider so it can call usePlayer().
// Calls useLyrics() which triggers a fetch the moment current song changes.
// Result lands in the lyricsApi cache — NowPlayingView reads from that cache
// instantly when the lyrics panel is opened.
function LyricsPrefetcher() {
  useLyrics(); // side-effect only — keep the cache warm
  // Load the Now Playing screen's code in the background so the first open is instant
  useEffect(() => {
    const t = setTimeout(() => { import('./views/NowPlayingView').catch(() => {}); }, 2500);
    return () => clearTimeout(t);
  }, []);
  return null;
}

// ─── View router ──────────────────────────────────────────────────────────────

function ViewRouter({ onNavigate }: { onNavigate: () => void }) {
  const { view } = useNav();
  useEffect(() => {
    onNavigate();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const content = (() => {
    switch (view.name) {
      case 'home':     return <HomeView />;
      case 'search':   return <SearchView />;
      case 'library':  return <LibraryView />;
      case 'playlists': return <PlaylistsView />;
      case 'playlist': return <PlaylistView id={view.id} />;
      case 'collection': return <CollectionView key={`${view.kind}:${view.id}`} kind={view.kind} id={view.id} title={view.title} />;
      case 'room':     return <RoomView />;
      case 'account':  return <AccountView />;
      case 'settings': return <SettingsView />;
      default:         return <HomeView />;
    }
  })();

  return (
    <Suspense fallback={<ViewFallback />}>
      {content}
    </Suspense>
  );
}

// ─── Now Playing overlay — open/close context ────────────────────────────────
// NowPlayingView needs to trigger the slide-down exit animation and only call
// back() once the animation finishes. We pass a single `closeOverlay` callback
// via context so the view doesn't need to know about animation state.

import { NowPlayingCloseCtx } from './nowPlayingClose';
export { useNowPlayingClose } from './nowPlayingClose';

// ─── Now Playing full-screen overlay ─────────────────────────────────────────

function NowPlayingOverlay() {
  const { view, back } = useNav();
  const isNowPlaying = view.name === 'nowplaying';

  // "visible" controls whether the overlay is in the DOM at all.
  // We keep it true until the exit animation finishes.
  const [visible, setVisible] = useState(false);
  const [exiting, setExiting] = useState(false);
  // 'fly': artwork flies between the mini player and Now Playing; 'slide': fallback
  const [mode, setMode] = useState<'fly' | 'slide'>('slide');
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // When the nav pushes nowplaying, show the overlay with the enter animation
  useEffect(() => {
    if (isNowPlaying) {
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
      const canFly = !!document.querySelector(MINI_ART);
      setMode(canFly ? 'fly' : 'slide');
      setExiting(false);
      setVisible(true);
      if (canFly) {
        // wait for Now Playing to mount and lay out, then fly mini → big
        requestAnimationFrame(() => requestAnimationFrame(() => { flyArt(MINI_ART, NP_ART, 460); }));
      }
    }
  }, [isNowPlaying]);

  // Called by NowPlayingView's close button / Escape / back
  const closeOverlay = useCallback(() => {
    if (exiting) return;
    const canFly = !!document.querySelector(MINI_ART) && !!document.querySelector(NP_ART);
    setMode(canFly ? 'fly' : 'slide');
    setExiting(true);
    if (canFly) flyArt(NP_ART, MINI_ART, 420);
    exitTimerRef.current = setTimeout(() => {
      setVisible(false);
      setExiting(false);
      back();
    }, canFly ? 360 : 340);
  }, [exiting, back]);

  if (!visible) return null;

  return (
    <NowPlayingCloseCtx.Provider value={closeOverlay}>
      <div
        className={[
          'fixed inset-0 z-50',
          mode === 'fly'
            ? (exiting ? 'animate-np-fade-out' : 'animate-np-fade-in')
            : (exiting ? 'animate-np-slide-down' : 'animate-np-slide-up'),
        ].join(' ')}
        style={{ transformOrigin: 'bottom center' }}
      >
        <Suspense fallback={<ViewFallback />}>
          <NowPlayingView />
        </Suspense>
      </div>
    </NowPlayingCloseCtx.Provider>
  );
}

// ─── Main app shell (shown only when logged in) ───────────────────────────────

function Shell() {
  const mainRef = useRef<HTMLElement>(null);
  const scrollToTop = () =>
    mainRef.current?.scrollTo({ top: 0, behavior: 'instant' });
  const { view } = useNav();
  const { current } = usePlayer();
  const showPlayer = view.name !== 'room' && !!current;
  const { navigate } = useNav();
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('room')) navigate({ name: 'room' });
  }, [navigate]);

  return (
    <div className="relative flex h-[100dvh] flex-col overflow-hidden bg-ink-950 text-ink-50">
      <div className="relative flex min-h-0 flex-1 lg:gap-3 lg:p-3 lg:pb-0">
        {/* Sidebar — hidden on mobile/tablet, shown on lg+ */}
        <aside className="hidden lg:block lg:shrink-0">
          <IconRail />
        </aside>

        {/* Content column: page + player. On desktop the player floats over the
            bottom of this column only, so the sidebar never changes height. */}
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          {/* Main scrollable content */}
          <main
            ref={mainRef}
            className="relative min-h-0 flex-1 overflow-y-auto
              lg:rounded-t-3xl lg:border lg:border-ink-800/50 lg:bg-ink-900/40"
          >
            <div className="pointer-events-none sticky top-0 z-10 h-24 bg-gradient-to-b
              from-ink-800/30 to-transparent sm:h-28 lg:h-32" />
            <div className="relative -mt-24 sm:-mt-28 lg:-mt-32 flex flex-col min-h-0">
              <TopBar />
              <ViewRouter onNavigate={scrollToTop} />
              {/* room under the floating desktop player */}
              {showPlayer && <div aria-hidden className="hidden h-28 shrink-0 lg:block" />}
            </div>
          </main>

          {/* Player bar — hidden in room view */}
          {showPlayer && (
            <div className="relative z-30 lg:pointer-events-none lg:absolute lg:inset-x-0 lg:bottom-0">
              <div className="lg:pointer-events-auto"><PlayerBar /></div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom nav — mobile/tablet only */}
      <BottomNav />

      {/* Now Playing fullscreen */}
      <NowPlayingOverlay />

    </div>
  );
}

// ─── Splash / loading screen ─────────────────────────────────────────────────
// Shown for the brief moment while Supabase resolves the persisted session on
// first load. Prevents a flash of the login screen for users who are already
// signed in (e.g. returning from a Google OAuth redirect).

function SplashScreen() {
  return (
    <div className="flex h-screen flex-col items-center justify-center gap-5 bg-ink-950">
      {/* Ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-20"
        style={{
          background:
            'radial-gradient(ellipse 70% 50% at 50% 0%, rgba(10,168,149,0.3) 0%, transparent 70%)',
        }}
      />
      {/* Logo mark */}
      <VibifyLogo size={64} className="animate-pulse drop-shadow-[0_0_24px_rgba(10,168,149,0.6)]" />
      <p className="font-display text-xl font-bold tracking-tight text-ink-50">Vibify</p>
    </div>
  );
}

// ─── Root ─────────────────────────────────────────────────────────────────────

export default function App() {
  const isLoggedIn = useIsLoggedIn();
  const [guestLimitOpen, setGuestLimitOpen] = useState(false);

  // authReady flips to true once the stored session has been checked
  // (instantly when a cached profile exists). Prevents a login-screen flash.
  const authReady = useAuthReady();

  // ── Portrait lock ──────────────────────────────────────────────────────────
  // screen.orientation.lock() only works in a PWA (standalone / fullscreen
  // display mode) or when the browser grants the permission. We call it
  // unconditionally and silently swallow the rejection in regular browser tabs
  // where it is not allowed. The manifest already declares "orientation":
  // "portrait" so Android Chrome respects it at install time regardless.
  useEffect(() => {
    const tryLock = async () => {
      try {
        // @ts-ignore — not all TS lib versions include this yet
        await screen.orientation?.lock?.('portrait');
      } catch {
        // Silently ignored — browser tab / unsupported platform
      }
    };
    tryLock();
  }, []);

  // When a user signs in (or is already signed in on load), pull their liked
  // songs, history and listening time so every device shows the same library.
  useEffect(() => {
    if (isLoggedIn) {
      loadLikesFromServer();
      loadHistoryFromServer();
    }
  }, [isLoggedIn]);

  useEffect(() => {
    const handleGuestLimit = () => setGuestLimitOpen(true);
    window.addEventListener('vibify-guest-limit', handleGuestLimit as EventListener);
    return () => window.removeEventListener('vibify-guest-limit', handleGuestLimit as EventListener);
  }, []);

  // While session is being resolved, show the branded splash screen
  if (!authReady) {
    return <SplashScreen />;
  }

  // Unauthenticated — show login page (with PWA install banner inside)
  if (!isLoggedIn) {
    return (
      <PWAInstallProvider>
        <Suspense fallback={<ViewFallback />}>
          <LoginView />
          <InstallPrompt />
        </Suspense>
      </PWAInstallProvider>
    );
  }

  // Authenticated — full app shell
  return (
    <PWAInstallProvider>
      <NavProvider>
        <PlayerProvider>
          <RoomProvider>
            <LyricsPrefetcher />
            <Shell />
            <InstallPrompt />
            <SongMenuHost />
          </RoomProvider>
          <NoticeModal
            open={guestLimitOpen}
            onClose={() => setGuestLimitOpen(false)}
            title="Guest limit reached"
          >
            Guest users can listen to 5 songs per hour. Sign in to keep listening without limits.
          </NoticeModal>
        </PlayerProvider>
      </NavProvider>
    </PWAInstallProvider>
  );
}

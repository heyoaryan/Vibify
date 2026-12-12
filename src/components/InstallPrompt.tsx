/**
 * InstallPrompt — pops up from the bottom shortly after the website opens and
 * offers the right way to install Vibify on this device:
 *
 *   Android            → "Install app" (Vibify Android app) · or add the web app
 *   iPhone / iPad      → "Add to Home Screen" (Share → Add to Home Screen steps)
 *   Mac  · Chrome/Edge → "Add to Dock" (one click, browser install prompt)
 *   Mac  · Safari      → "Add to Dock" (File → Add to Dock steps)
 *   Windows · Chrome/Edge → "Install on Windows" (one click, pins to Start/taskbar)
 *
 * Never shown inside the Vibify app or when already installed. Dismissing hides
 * it for 7 days; the top-bar ⬇ button opens it any time (openInstallPrompt()).
 */
import { useEffect, useState } from 'react';
import { Check, Download, Laptop, Monitor, MoreVertical, Plus, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { isNativeApp } from '../native';
import { Portal } from './Portal';
import { VibifyLogo } from './VibifyLogo';
import { toast } from '../toast';

export const ANDROID_DOWNLOAD_URL = '/download';
const DISMISS_KEY = 'vibify-install-dismissed-at';
const INSTALLED_KEY = 'vibify-web-installed';
const SNOOZE_MS = 7 * 24 * 3600 * 1000;

// ─── Browser install prompt (captured as early as possible) ──────────────────
type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let deferred: BIPEvent | null = null;
const subs = new Set<() => void>();
const ping = () => subs.forEach(fn => fn());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BIPEvent;
    ping();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    try { localStorage.setItem(INSTALLED_KEY, '1'); } catch { /* ignore */ }
    toast('Vibify installed 🎉');
    ping();
  });
}

let openRequested = false;
/** Open the install popup now (ignores the 7-day snooze). */
export function openInstallPrompt() {
  openRequested = true;
  ping();
}

// ─── Platform detection ──────────────────────────────────────────────────────
type OS = 'ios' | 'android' | 'mac' | 'windows' | 'linux';
type Browser = 'safari' | 'chrome' | 'edge' | 'firefox' | 'samsung' | 'opera' | 'other';

function detect(): { os: OS; browser: Browser; ipad: boolean; safariVersion: number } {
  const ua = navigator.userAgent;
  const ipad = /ipad/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const os: OS = /iphone|ipod/i.test(ua) || ipad ? 'ios'
    : /android/i.test(ua) ? 'android'
    : /mac/i.test(navigator.platform || ua) ? 'mac'
    : /win/i.test(navigator.platform || ua) ? 'windows'
    : 'linux';
  const browser: Browser = /edg(e|a|ios)?\//i.test(ua) ? 'edge'
    : /samsungbrowser/i.test(ua) ? 'samsung'
    : /opr\/|opera/i.test(ua) ? 'opera'
    : /firefox|fxios/i.test(ua) ? 'firefox'
    : /chrome|crios|chromium/i.test(ua) ? 'chrome'
    : /safari/i.test(ua) ? 'safari'
    : 'other';
  const v = ua.match(/Version\/(\d+)/);
  return { os, browser, ipad, safariVersion: v ? Number(v[1]) : 0 };
}

function isInstalled(): boolean {
  return isNativeApp()
    || window.matchMedia('(display-mode: standalone)').matches
    || window.matchMedia('(display-mode: window-controls-overlay)').matches
    || (navigator as { standalone?: boolean }).standalone === true;
}

// ─── UI bits ─────────────────────────────────────────────────────────────────
function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-400/15 text-xs font-bold text-brand-300">{n}</span>
      <span className="pt-1 text-sm leading-snug text-ink-200">{children}</span>
    </li>
  );
}
const K = ({ children }: { children: React.ReactNode }) => (
  <b className="mx-0.5 inline-flex items-center gap-1 rounded-md bg-white/10 px-1.5 py-0.5 text-[13px] font-semibold text-ink-50">{children}</b>
);

function PrimaryButton({ onClick, href, icon: Icon, title, sub }: {
  onClick?: () => void; href?: string; icon: typeof Download; title: string; sub: string;
}) {
  const cls = 'flex w-full items-center gap-3.5 rounded-2xl bg-brand-400 p-3.5 text-left text-ink-950 shadow-glow transition hover:brightness-110 active:scale-[0.99]';
  const body = (
    <>
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-ink-950/15"><Icon size={22} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold">{title}</span>
        <span className="block text-xs text-ink-950/70">{sub}</span>
      </span>
    </>
  );
  return href ? <a href={href} onClick={onClick} className={cls}>{body}</a> : <button onClick={onClick} className={cls}>{body}</button>;
}

function SecondaryButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] py-3 text-sm font-semibold text-ink-100 transition hover:bg-white/[0.08]">
      {children}
    </button>
  );
}

// ─── Component ───────────────────────────────────────────────────────────────
export function InstallPrompt() {
  const [open, setOpen] = useState(false);
  const [, force] = useState(0);
  const [showSteps, setShowSteps] = useState(false);
  const env = useState(detect)[0];

  // Auto-open shortly after the site loads (unless installed / snoozed / unsupported)
  useEffect(() => {
    if (isInstalled()) return;
    let snoozed = false;
    try {
      snoozed = Date.now() - Number(localStorage.getItem(DISMISS_KEY) || 0) < SNOOZE_MS
        || localStorage.getItem(INSTALLED_KEY) === '1';
    } catch { /* ignore */ }
    const firefoxDesktop = env.browser === 'firefox' && (env.os === 'mac' || env.os === 'windows' || env.os === 'linux');
    if (snoozed || firefoxDesktop) return;
    const t = setTimeout(() => setOpen(true), 2500);
    return () => clearTimeout(t);
  }, [env]);

  // React to install-prompt availability and manual opens
  useEffect(() => {
    const fn = () => {
      if (openRequested) { openRequested = false; setShowSteps(false); setOpen(true); }
      force(x => x + 1);
    };
    subs.add(fn);
    return () => { subs.delete(fn); };
  }, []);

  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); close(); } };
    document.addEventListener('keydown', h, true);
    return () => document.removeEventListener('keydown', h, true);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open || isNativeApp()) return null;

  const close = () => {
    setOpen(false);
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* ignore */ }
  };

  /** One-click install through the browser; falls back to the manual steps. */
  const promptInstall = async () => {
    if (!deferred) { setShowSteps(true); return; }
    const ev = deferred;
    deferred = null;
    try {
      await ev.prompt();
      const { outcome } = await ev.userChoice;
      if (outcome === 'accepted') setOpen(false);
    } catch { setShowSteps(true); }
    force(x => x + 1);
  };

  const { os, browser, ipad, safariVersion } = env;
  const canOneClick = !!deferred;
  const installed = isInstalled();

  let title = 'Install Vibify';
  let subtitle = 'Faster, full-screen, one tap away.';
  let content: React.ReactNode = null;

  if (os === 'android') {
    title = 'Get the Vibify app';
    subtitle = 'Lock-screen controls and background play.';
    content = (
      <>
        <PrimaryButton href={ANDROID_DOWNLOAD_URL} onClick={() => setTimeout(close, 400)} icon={Download}
          title="Install app" sub="Vibify for Android · free" />
        {showSteps ? (
          <ol className="space-y-2.5 rounded-2xl bg-white/[0.04] p-4">
            {browser === 'samsung' ? (
              <><Step n={1}>Tap the <K>≡</K> menu at the bottom</Step><Step n={2}>Tap <K>Add page to</K> → <K>Home screen</K></Step></>
            ) : browser === 'firefox' ? (
              <><Step n={1}>Tap the <K><MoreVertical size={13} /></K> menu</Step><Step n={2}>Tap <K>Install</K></Step></>
            ) : (
              <><Step n={1}>Tap the <K><MoreVertical size={13} /></K> menu in the top right</Step><Step n={2}>Tap <K>Add to Home screen</K> or <K>Install app</K></Step></>
            )}
          </ol>
        ) : (
          <SecondaryButton onClick={canOneClick ? promptInstall : () => setShowSteps(true)}>
            <PlusSquare size={16} /> Or add the web app to Home screen
          </SecondaryButton>
        )}
        <p className="px-1 text-[11px] leading-relaxed text-ink-500">After the download, open the file. If Android asks, allow “Install unknown apps” for your browser.</p>
      </>
    );
  } else if (os === 'ios') {
    title = 'Add Vibify to Home Screen';
    subtitle = ipad ? 'Opens full-screen like an app on your iPad.' : 'Opens full-screen like an app on your iPhone.';
    content = (
      <ol className="space-y-3 rounded-2xl bg-white/[0.04] p-4">
        <Step n={1}>Tap <K><Share size={13} /> Share</K> {browser === 'safari' ? (ipad ? 'at the top of Safari' : 'at the bottom of Safari') : 'in the address bar'}</Step>
        <Step n={2}>Scroll down and tap <K><PlusSquare size={13} /> Add to Home Screen</K></Step>
        <Step n={3}>Tap <K>Add</K> — Vibify appears on your Home Screen</Step>
      </ol>
    );
  } else if (os === 'mac') {
    title = 'Add Vibify to your Dock';
    subtitle = 'Its own window, right in your Dock.';
    if (browser === 'safari') {
      content = safariVersion && safariVersion < 17 ? (
        <p className="rounded-2xl bg-white/[0.04] p-4 text-sm text-ink-300">“Add to Dock” needs Safari 17 (macOS Sonoma) or newer. Update macOS, or open Vibify in Chrome or Edge to install it.</p>
      ) : (
        <>
          {!showSteps && <PrimaryButton onClick={() => setShowSteps(true)} icon={Plus} title="Add to Dock" sub="Two clicks in Safari" />}
          {showSteps && (
            <ol className="space-y-3 rounded-2xl bg-white/[0.04] p-4">
              <Step n={1}>In the menu bar, click <K>File</K></Step>
              <Step n={2}>Choose <K>Add to Dock…</K></Step>
              <Step n={3}>Click <K>Add</K> — Vibify is now in your Dock</Step>
            </ol>
          )}
        </>
      );
    } else {
      content = (
        <>
          <PrimaryButton onClick={promptInstall} icon={Plus} title="Add to Dock"
            sub={canOneClick ? 'One click — opens in its own window' : 'Install from your browser'} />
          {showSteps && (
            <ol className="space-y-3 rounded-2xl bg-white/[0.04] p-4">
              {browser === 'edge'
                ? <><Step n={1}>Click <K>⋯</K> in the top right</Step><Step n={2}>Choose <K>Apps</K> → <K>Install Vibify</K></Step></>
                : <><Step n={1}>Click the <K><Monitor size={13} /></K> install icon at the right end of the address bar</Step><Step n={2}>Click <K>Install</K></Step></>}
              <Step n={3}>Right-click Vibify in the Dock → <K>Options</K> → <K>Keep in Dock</K></Step>
            </ol>
          )}
        </>
      );
    }
  } else {
    // Windows / Linux
    const win = os === 'windows';
    title = win ? 'Install Vibify on Windows' : 'Install Vibify';
    subtitle = win ? 'Start menu, taskbar and its own window.' : 'Its own window and a launcher icon.';
    content = (
      <>
        <PrimaryButton onClick={promptInstall} icon={win ? Laptop : Monitor}
          title={win ? 'Install on Windows' : 'Install app'}
          sub={canOneClick ? 'One click — pin it to your taskbar' : 'Install from your browser'} />
        {showSteps && (
          <ol className="space-y-3 rounded-2xl bg-white/[0.04] p-4">
            {browser === 'edge'
              ? <><Step n={1}>Click <K>⋯</K> in the top right</Step><Step n={2}>Choose <K>Apps</K> → <K>Install Vibify</K></Step></>
              : browser === 'firefox'
                ? <Step n={1}>Firefox can’t install web apps. Open Vibify in <K>Edge</K> or <K>Chrome</K> and click Install.</Step>
                : <><Step n={1}>Click the <K><Monitor size={13} /></K> install icon at the right end of the address bar</Step><Step n={2}>Click <K>Install</K></Step></>}
            {win && browser !== 'firefox' && <Step n={3}>Right-click Vibify on the taskbar → <K>Pin to taskbar</K></Step>}
          </ol>
        )}
      </>
    );
  }

  return (
    <Portal>
      <div className="fixed inset-0 z-[110] flex items-end justify-center sm:items-end sm:pb-6" role="dialog" aria-modal="true" aria-label={title}>
        <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px] animate-fade-in" onClick={close} />
        <div className="relative z-10 w-full max-w-md overflow-hidden rounded-t-[28px] border border-white/10 bg-ink-950/95 p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl backdrop-blur-xl animate-sheet-up sm:rounded-[28px]">
          <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-brand-400/25 blur-3xl" />
          <div className="relative mx-auto mb-4 h-[5px] w-10 rounded-full bg-white/20 sm:hidden" />
          <div className="relative flex items-start gap-4">
            <VibifyLogo size={52} className="shrink-0 drop-shadow-[0_0_18px_rgba(10,168,149,0.5)]" />
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-lg font-bold leading-tight text-white sm:text-xl">{installed ? 'Vibify is installed' : title}</h2>
              <p className="mt-1 text-sm text-ink-400">{installed ? 'You’re all set.' : subtitle}</p>
            </div>
            <button onClick={close} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/[0.08] text-ink-200 transition hover:bg-white/[0.14]">
              <X size={17} />
            </button>
          </div>

          <div className="relative mt-5 space-y-3">
            {installed ? (
              <p className="flex items-center gap-2 rounded-2xl bg-white/[0.04] p-4 text-sm text-ink-200"><Check size={16} className="text-brand-300" /> Open Vibify from your Home Screen, Dock or Start menu.</p>
            ) : content}
            {!installed && os !== 'android' && os !== 'ios' && (
              <a href={ANDROID_DOWNLOAD_URL} className="flex items-center justify-center gap-1.5 pt-1 text-xs font-semibold text-ink-400 hover:text-ink-100">
                <Smartphone size={13} /> Also get the Android app
              </a>
            )}
            <button onClick={close} className="w-full pt-1 text-center text-xs font-semibold text-ink-500 hover:text-ink-200">Not now</button>
          </div>

          {/* iPhone Safari: point at the Share button in the bottom toolbar */}
          {os === 'ios' && !ipad && browser === 'safari' && !installed && (
            <div aria-hidden className="pointer-events-none mt-2 flex justify-center text-brand-300">
              <span className="animate-bounce text-2xl leading-none">↓</span>
            </div>
          )}
        </div>
      </div>
    </Portal>
  );
}

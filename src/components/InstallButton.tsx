/**
 * "Get the app" — top-bar button that opens a sheet with the right way to get
 * Vibify on this device:
 *   Android  → download the Android app (APK) from /download (redirects to the latest build)
 *   iPhone   → add the web app to the Home Screen (no App Store build yet)
 *   Desktop  → install the web app, or grab the Android app for your phone
 * Hidden inside the Vibify app itself.
 */
import { useEffect, useState } from 'react';
import { Apple, Check, Download, Laptop, MonitorDown, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../pwaInstall';
import { isNativeApp } from '../native';
import { Portal } from './Portal';
import { VibifyLogo } from './VibifyLogo';

export const ANDROID_DOWNLOAD_URL = '/download';

type Platform = 'android' | 'ios' | 'desktop';

function detectPlatform(): Platform {
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
  return 'desktop';
}

function GetAppSheet({ onClose }: { onClose: () => void }) {
  const { state, install, triggerGuide } = usePWAInstall();
  const platform = detectPlatform();
  const webInstalled = state === 'hidden' || state === 'installed';

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    document.addEventListener('keydown', h, true);
    return () => document.removeEventListener('keydown', h, true);
  }, [onClose]);

  const installWeb = () => {
    onClose();
    if (state === 'available') install(); else triggerGuide();
  };

  const AndroidCard = ({ primary }: { primary: boolean }) => (
    <a href={ANDROID_DOWNLOAD_URL} onClick={() => setTimeout(onClose, 300)}
      className={`flex items-center gap-4 rounded-2xl p-4 transition active:scale-[0.99] ${primary
        ? 'bg-brand-400 text-ink-950 shadow-glow hover:brightness-110'
        : 'border border-white/10 bg-white/[0.04] text-ink-50 hover:bg-white/[0.08]'}`}>
      <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${primary ? 'bg-ink-950/15' : 'bg-white/10'}`}><Smartphone size={22} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold">Download for Android</span>
        <span className={`block text-xs ${primary ? 'text-ink-950/70' : 'text-ink-400'}`}>Vibify app · APK · lock-screen controls &amp; background play</span>
      </span>
      <Download size={20} />
    </a>
  );

  const WebCard = ({ primary, icon: Icon, title, text }: { primary: boolean; icon: typeof Laptop; title: string; text: string }) => (
    <button onClick={installWeb} disabled={webInstalled}
      className={`flex w-full items-center gap-4 rounded-2xl p-4 text-left transition active:scale-[0.99] disabled:opacity-60 ${primary
        ? 'bg-brand-400 text-ink-950 shadow-glow hover:brightness-110'
        : 'border border-white/10 bg-white/[0.04] text-ink-50 hover:bg-white/[0.08]'}`}>
      <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${primary ? 'bg-ink-950/15' : 'bg-white/10'}`}><Icon size={22} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold">{webInstalled ? 'Web app installed' : title}</span>
        <span className={`block text-xs ${primary ? 'text-ink-950/70' : 'text-ink-400'}`}>{text}</span>
      </span>
      {webInstalled ? <Check size={20} /> : <MonitorDown size={20} />}
    </button>
  );

  return (
    <Portal>
      <div className="fixed inset-0 z-[95] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label="Get the Vibify app">
        <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-fade-in" onClick={onClose} />
        <div className="relative z-10 w-full max-w-md overflow-hidden rounded-t-[28px] border border-white/10 bg-ink-950 p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl animate-sheet-up sm:rounded-[28px] sm:animate-sheet-in">
          <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-brand-400/25 blur-3xl" />
          <div className="relative mx-auto mb-4 h-[5px] w-10 rounded-full bg-white/20 sm:hidden" />
          <div className="relative flex items-start gap-4">
            <VibifyLogo size={52} className="shrink-0 drop-shadow-[0_0_18px_rgba(10,168,149,0.5)]" />
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-xl font-bold text-white">Get the Vibify app</h2>
              <p className="mt-0.5 text-sm text-ink-400">Music in your pocket — with controls on your lock screen.</p>
            </div>
            <button onClick={onClose} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/[0.08] text-ink-200 hover:bg-white/[0.14]">
              <X size={17} />
            </button>
          </div>

          <div className="relative mt-5 space-y-3">
            {platform === 'android' && (
              <>
                <AndroidCard primary />
                <WebCard primary={false} icon={MonitorDown} title="Or add the web app" text="Lightweight, no download" />
                <p className="px-1 text-[11px] leading-relaxed text-ink-500">
                  After downloading, open the file and allow “Install unknown apps” for your browser if Android asks.
                </p>
              </>
            )}
            {platform === 'ios' && (
              <>
                <WebCard primary icon={Apple} title="Add to Home Screen" text="Tap Share, then “Add to Home Screen”" />
                <div className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm text-ink-300">
                  <Share size={18} className="mt-0.5 shrink-0 text-brand-300" />
                  <span>On iPhone, Vibify installs from Safari: tap <b className="text-ink-100">Share</b> → <b className="text-ink-100">Add to Home Screen</b>. It opens full-screen like an app.</span>
                </div>
              </>
            )}
            {platform === 'desktop' && (
              <>
                <WebCard primary icon={Laptop} title="Install on this computer" text="Opens in its own window, works offline" />
                <AndroidCard primary={false} />
              </>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
}

export function InstallButton({ className = '' }: { className?: string }) {
  const [open, setOpen] = useState(false);
  if (isNativeApp()) return null; // already in the app
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="Get the app"
        title="Get the app"
        className={`grid h-10 w-10 place-items-center rounded-full bg-brand-500/15 text-brand-300 transition hover:bg-brand-500/30 active:scale-95 ${className}`}
      >
        <Download size={17} aria-hidden="true" />
      </button>
      {open && <GetAppSheet onClose={() => setOpen(false)} />}
    </>
  );
}

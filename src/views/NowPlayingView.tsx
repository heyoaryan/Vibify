import {
  ChevronDown, Heart, ListMusic, Mic2, MoreHorizontal,
  Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward,
  X,
  ChevronUp, History, Sparkles,
} from 'lucide-react';
import { useState, useEffect, useLayoutEffect, useRef, memo, useMemo } from 'react';
import { openArtist } from '../openArtist';

// ─── Shimmer keyframes — injected once ───────────────────────────────────────
const NP_KEYFRAMES = `
  @keyframes npShineR2L {
    0%   { transform: translateX(80%);  opacity: 0; }
    8%   { opacity: 1; }
    92%  { opacity: 1; }
    100% { transform: translateX(-80%); opacity: 0; }
  }
  @keyframes npShineL2R {
    0%   { transform: translateX(-80%); opacity: 0; }
    8%   { opacity: 1; }
    92%  { opacity: 1; }
    100% { transform: translateX(80%);  opacity: 0; }
  }
`;
let _npInjected = false;
function injectNPStyles() {
  if (_npInjected || typeof document === 'undefined') return;
  const s = document.createElement('style');
  s.textContent = NP_KEYFRAMES;
  document.head.appendChild(s);
  _npInjected = true;
}

import { usePlayer, usePlayback } from '../player';
import { useNav } from '../nav';
import { useNowPlayingClose } from '../nowPlayingClose';
import { formatTime, gradientStyle, imgSize } from '../lib';
import { useLyrics } from '../useLyrics';
import type { Song } from '../types';
import { Artwork } from '../components/Artwork';
import { SeekSlider } from '../components/Sliders';
import { Lyrics } from '../components/Lyrics';
import { useLikes } from '../likes';
import { getSettings } from '../settings';
import { openSongMenu } from '../components/SongMenu';
import { BlurBg } from '../components/BlurBg';
import { LITE } from '../lite';
import { toast } from '../toast';
import { flyFromBox, snapshotArt, NP_ART } from '../flyArt';

// ─────────────────────────────────────────────────────────────────────────────
// Shared backdrop + portal wrapper
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// Action Sheet  (3-dot menu)
// ─────────────────────────────────────────────────────────────────────────────


// ─────────────────────────────────────────────────────────────────────────────
// Queue  — bottom sheet on phones, side panel on desktop
// ─────────────────────────────────────────────────────────────────────────────

/** Thin live progress bar for the now-playing card (own 60fps subscription). */
const QueueProgress = memo(function QueueProgress({ fallback }: { fallback: number }) {
  const { position, duration } = usePlayback();
  const d = duration || fallback || 1;
  return (
    <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-white/15">
      <div className="h-full rounded-full bg-white" style={{ width: `${Math.min(100, (position / d) * 100)}%` }} />
    </div>
  );
});

function EqBars({ size = 'md' }: { size?: 'sm' | 'md' }) {
  return (
    <span className={`flex items-end gap-[2px] ${size === 'sm' ? 'h-3' : 'h-4'}`}>
      {[0.6, 1, 0.4, 0.8].map((h, i) => (
        <span key={i} className="w-[3px] rounded-full bg-white animate-bar-rise"
          style={{ height: `${h * 100}%`, animationDelay: `${i * 0.14}s` }} />
      ))}
    </span>
  );
}

function QueueDrawer({
  queue,
  currentIndex,
  onPlay,
  onClose,
}: {
  queue: Song[];
  currentIndex: number;
  onPlay: (id: string) => void;
  onClose: () => void;
}) {
  const { isPlaying, shuffle, repeat, toggleShuffle, cycleRepeat, removeFromQueue, moveInQueue, clearUpNext } = usePlayer();
  const [showHistory, setShowHistory] = useState(false);
  const nowPlaying = queue[currentIndex];
  const upNext     = queue.slice(currentIndex + 1);
  const played     = queue.slice(0, currentIndex).reverse();
  const minutesLeft = Math.round(upNext.reduce((t, s) => t + (s.duration || 0), 0) / 60);
  const autoPlay = getSettings().autoPlay;

  // Lock scroll + Escape, same as the other sheets
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    document.addEventListener('keydown', h, true);
    return () => { document.body.style.overflow = prev; document.removeEventListener('keydown', h, true); };
  }, [onClose]);

  const chip = (active: boolean) =>
    `flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
      active ? 'bg-white text-ink-950' : 'bg-white/10 text-white/80 hover:bg-white/15'}`;

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center lg:items-stretch lg:justify-end" role="dialog" aria-modal="true" aria-label="Queue">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-fade-in" onClick={onClose} />

      <div
        className="relative z-10 flex h-[88dvh] w-full flex-col overflow-hidden rounded-t-[28px] border border-white/10 shadow-2xl animate-sheet-up
          lg:h-full lg:w-[420px] lg:rounded-none lg:rounded-l-[28px] lg:border-y-0 lg:border-r-0 lg:animate-fade-in"
        onClick={e => e.stopPropagation()}
      >
        {/* Glassy background tinted by the current artwork */}
        <div className="absolute inset-0 bg-ink-950" />
        {nowPlaying?.imageUrl && (
          <BlurBg src={imgSize(nowPlaying.imageUrl, 50)} className="scale-150 opacity-70" />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-ink-950/60 to-ink-950/90" />

        <div className="relative flex min-h-0 flex-1 flex-col">
          {/* Handle (phones) */}
          <div className="flex justify-center pt-3 lg:hidden">
            <div className="h-[5px] w-10 rounded-full bg-white/30" />
          </div>

          {/* Header */}
          <div className="flex shrink-0 items-start justify-between px-5 pb-3 pt-3 lg:pt-7">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">Queue</h2>
              <p className="mt-0.5 text-xs font-medium text-white/55">
                {upNext.length ? `${upNext.length} song${upNext.length === 1 ? '' : 's'} up next${minutesLeft ? ` · ${minutesLeft} min` : ''}` : 'Nothing up next'}
              </p>
            </div>
            <button onClick={onClose} aria-label="Close queue"
              className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white">
              <X size={17} />
            </button>
          </div>

          {/* Playback mode chips */}
          <div className="flex shrink-0 gap-2 px-5 pb-4">
            <button onClick={toggleShuffle} className={chip(shuffle)} aria-pressed={shuffle}>
              <Shuffle size={14} /> Shuffle
            </button>
            <button onClick={cycleRepeat} className={chip(repeat !== 'off')} aria-label="Repeat">
              {repeat === 'one' ? <Repeat1 size={14} /> : <Repeat size={14} />}
              {repeat === 'one' ? 'Repeat one' : repeat === 'all' ? 'Repeat all' : 'Repeat'}
            </button>
          </div>

          <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-3 pb-8">
            {/* Now playing card */}
            {nowPlaying && (
              <div className="mx-2 mb-5 flex items-center gap-3.5 rounded-2xl bg-white/[0.09] p-3 ring-1 ring-white/10">
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl shadow-lg">
                  <Artwork title={nowPlaying.title} hue={nowPlaying.hue} hue2={nowPlaying.hue2} imageUrl={nowPlaying.imageUrl} className="h-full w-full" rounded="rounded-xl" />
                  {isPlaying && (
                    <div className="absolute inset-0 grid place-items-center bg-black/35"><EqBars /></div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-white/55">Now playing</p>
                  <p className="mt-0.5 truncate text-[15px] font-semibold text-white">{nowPlaying.title}</p>
                  <p className="truncate text-xs text-white/60">{nowPlaying.artist}</p>
                  <QueueProgress fallback={nowPlaying.duration} />
                </div>
              </div>
            )}

            {/* Up next */}
            <div className="mb-1 flex items-center justify-between px-2">
              <p className="text-sm font-bold text-white">Up next</p>
              {upNext.length > 0 && (
                <button onClick={clearUpNext} className="rounded-full px-2.5 py-1 text-xs font-semibold text-white/55 transition hover:bg-white/10 hover:text-white">
                  Clear
                </button>
              )}
            </div>

            {upNext.length === 0 ? (
              <div className="mx-2 mt-2 flex items-center gap-3 rounded-2xl border border-dashed border-white/15 px-4 py-5 text-sm text-white/55">
                <Sparkles size={18} className="shrink-0 text-brand-300" />
                {autoPlay ? 'Autoplay is on — similar songs will keep playing after this one.' : 'Your queue ends after this song.'}
              </div>
            ) : (
              <ul className="space-y-0.5">
                {upNext.map((s, i) => (
                  <li key={s.id} className="group flex items-center gap-1 rounded-xl pr-1 transition-colors hover:bg-white/[0.07]">
                    <button onClick={() => { onPlay(s.id); onClose(); }} className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2 text-left">
                      <span className="w-5 shrink-0 text-center text-xs font-semibold tabular-nums text-white/40">{i + 1}</span>
                      <Artwork title={s.title} hue={s.hue} hue2={s.hue2} imageUrl={s.imageUrl} className="h-12 w-12 shrink-0" rounded="rounded-lg" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-white">{s.title}</span>
                        <span className="block truncate text-xs text-white/50">{s.artist}</span>
                      </span>
                      <span className="hidden shrink-0 text-xs tabular-nums text-white/35 sm:block lg:group-hover:hidden">{formatTime(s.duration)}</span>
                    </button>
                    <div className="flex shrink-0 flex-col lg:hidden lg:group-hover:flex">
                      <button onClick={() => moveInQueue(s.id, -1)} disabled={i === 0} aria-label={`Move ${s.title} up`}
                        className="grid h-6 w-7 place-items-center rounded-md text-white/50 transition hover:bg-white/10 hover:text-white disabled:opacity-20">
                        <ChevronUp size={15} />
                      </button>
                      <button onClick={() => moveInQueue(s.id, 1)} disabled={i === upNext.length - 1} aria-label={`Move ${s.title} down`}
                        className="grid h-6 w-7 place-items-center rounded-md text-white/50 transition hover:bg-white/10 hover:text-white disabled:opacity-20">
                        <ChevronDown size={15} />
                      </button>
                    </div>
                    <button onClick={() => removeFromQueue(s.id)} aria-label={`Remove ${s.title} from queue`}
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/45 transition hover:bg-white/10 hover:text-white lg:opacity-0 lg:group-hover:opacity-100">
                      <X size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {/* History */}
            {played.length > 0 && (
              <div className="mt-6">
                <button onClick={() => setShowHistory(v => !v)}
                  className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-sm font-bold text-white/70 transition hover:bg-white/[0.06]">
                  <History size={15} /> History
                  <span className="text-xs font-semibold text-white/40">{played.length}</span>
                  <ChevronDown size={16} className={`ml-auto transition-transform ${showHistory ? 'rotate-180' : ''}`} />
                </button>
                {showHistory && (
                  <ul className="mt-1 space-y-0.5 opacity-70">
                    {played.map(s => (
                      <li key={s.id}>
                        <button onClick={() => { onPlay(s.id); onClose(); }}
                          className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-white/[0.07]">
                          <Artwork title={s.title} hue={s.hue} hue2={s.hue2} imageUrl={s.imageUrl} className="h-10 w-10 shrink-0" rounded="rounded-lg" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm text-white">{s.title}</span>
                            <span className="block truncate text-xs text-white/50">{s.artist}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// LyricsPanel — subscribes to 60fps PlaybackContext.
// Isolated so the rest of NowPlayingView doesn't re-render on every position tick.
// ─────────────────────────────────────────────────────────────────────────────
const LyricsPanel = memo(function LyricsPanel({
  seek,
  lyricsLines,
  lyricsStatus,
  songTitle,
  artist,
  imageUrl,
  variant,
}: {
  variant?: 'mobile' | 'desktop';
  seek: (s: number) => void;
  lyricsLines: import('../lyrics').LyricLine[];
  lyricsStatus: import('../lyricsApi').LyricsFetchStatus;
  songTitle: string;
  artist?: string;
  imageUrl?: string;
}) {
  const { position } = usePlayback();
  return (
    <Lyrics
      lines={lyricsLines}
      position={position}
      status={lyricsStatus}
      onSeek={seek}
      songTitle={songTitle}
      artist={artist}
      imageUrl={imageUrl}
      variant={variant}
    />
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// SeekBar — subscribes to 60fps PlaybackContext.
// Isolated so NowPlayingView body doesn't re-render on every position tick.
// ─────────────────────────────────────────────────────────────────────────────
const SeekBar = memo(function SeekBar({
  seek,
  songDuration,
}: {
  seek: (s: number) => void;
  songDuration: number;
}) {
  const { position, duration } = usePlayback();
  const dur = duration || songDuration;
  return (
    <div>
      <SeekSlider value={position} max={dur} onSeek={seek} ariaLabel="Seek" />
       <div className="flex justify-between text-xs font-medium tabular-nums text-white/60 sm:text-sm">
         <span className="shrink-0">{formatTime(position)}</span>
         <span className="shrink-0">{formatTime(dur)}</span>
       </div>
    </div>
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// useIsDesktop — true on wide screens (lg breakpoint), where lyrics get the
// Apple Music style two-column layout.
// ─────────────────────────────────────────────────────────────────────────────
function useIsDesktop() {
  const query = '(min-width: 1024px)';
  const [is, setIs] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setIs(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return is;
}

// ─────────────────────────────────────────────────────────────────────────────
// ArtCarousel — the queue's covers on a rail. Each cover keeps its element
// (keyed by song id), so when the song changes the covers glide into their new
// slots: the next cover slides into the centre and grows, the old one shrinks away.
// ─────────────────────────────────────────────────────────────────────────────
const ART_SIZE = 'w-[min(84vw,50vh,480px)]';

const ArtCarousel = memo(function ArtCarousel({
  queue, index, isPlaying, onPrev, onNext,
}: {
  queue: Song[]; index: number; isPlaying: boolean; onPrev: () => void; onNext: () => void;
}) {
  const slots: Array<{ offset: number; song: Song }> = [];
  for (let o = -2; o <= 2; o++) {
    const song = queue[index + o];
    if (song) slots.push({ offset: o, song });
  }
  return (
    <div className={`relative mx-auto aspect-square ${ART_SIZE}`}>
      {slots.map(({ offset, song }) => {
        const center = offset === 0;
        const scale = center ? (isPlaying ? 1 : 0.93) : 0.72;
        const opacity = center ? 1 : Math.abs(offset) === 1 ? 0.5 : 0;
        return (
          <button
            key={song.id}
            type="button"
            tabIndex={center || Math.abs(offset) > 1 ? -1 : 0}
            aria-label={center ? undefined : `${offset < 0 ? 'Previous' : 'Next'}: ${song.title}`}
            onClick={center ? undefined : offset < 0 ? onPrev : onNext}
            className={`absolute inset-0 ${center ? 'cursor-default' : 'cursor-pointer'}`}
            style={{
              transform: `translateX(${offset * 96}%) scale(${scale})`,
              opacity,
              zIndex: center ? 2 : 1,
              pointerEvents: Math.abs(offset) > 1 ? 'none' : undefined,
              // Lite: no animated filter (very slow in the Android WebView) — opacity does the dimming
              transition: LITE
                ? 'transform 520ms cubic-bezier(0.32,0.72,0,1), opacity 520ms ease'
                : 'transform 560ms cubic-bezier(0.32,0.72,0,1), opacity 560ms ease, filter 560ms ease',
              filter: LITE || center ? undefined : 'brightness(0.75) saturate(0.9)',
              willChange: Math.abs(offset) <= 1 ? 'transform, opacity' : undefined,
            }}
          >
            {center && (
              <div
                aria-hidden
                className="lite-hide absolute -inset-4 rounded-[2rem] opacity-55 blur-2xl"
                style={song.imageUrl
                  ? { backgroundImage: `url(${imgSize(song.imageUrl, 50)})`, backgroundSize: 'cover' }
                  : { background: `linear-gradient(135deg, hsl(${song.hue} 70% 45%), hsl(${song.hue2} 70% 30%))` }}
              />
            )}
            <div data-np-art={center ? '' : undefined}
              className="relative h-full w-full overflow-hidden rounded-2xl shadow-2xl ring-1 ring-white/10 sm:rounded-3xl">
              <Artwork title={song.title} hue={song.hue} hue2={song.hue2} imageUrl={song.imageUrl}
                className="h-full w-full" rounded="rounded-2xl sm:rounded-3xl" hiRes />
            </div>
          </button>
        );
      })}
    </div>
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// LyricsPreview — small card under the controls with the current synced line.
// Subscribes to position itself so the main view doesn't re-render each tick.
// ─────────────────────────────────────────────────────────────────────────────
const LyricsPreview = memo(function LyricsPreview({
  lines, status, onOpen,
}: {
  lines: import('../lyrics').LyricLine[];
  status: import('../lyricsApi').LyricsFetchStatus;
  onOpen: () => void;
}) {
  const { position } = usePlayback();
  const synced = status === 'synced';
  const idx = useMemo(() => {
    if (!synced) return -1;
    let i = -1;
    for (let k = 0; k < lines.length; k++) { if (lines[k].t <= position + 0.25) i = k; else break; }
    return i;
  }, [lines, position, synced]);

  if (status === 'none' || status === 'idle' || (!lines.length && status !== 'loading')) return null;

  const textLines = lines.filter(l => l.text.trim());
  const currentLine = synced ? (lines[idx]?.text || '♪') : (textLines[0]?.text ?? '');
  const nextLine = synced ? (lines.slice(idx + 1).find(l => l.text.trim())?.text ?? '') : (textLines[1]?.text ?? '');

  return (
    <button
      onClick={onOpen}
      className="mt-4 w-full rounded-2xl bg-white/[0.08] px-4 py-3 text-left ring-1 ring-white/10 backdrop-blur-md transition active:scale-[0.99]"
    >
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-wider text-white/60">Lyrics</span>
        <span className="text-[11px] font-semibold text-white/50">{synced ? 'Synced' : 'Tap to view'}</span>
      </div>
      {status === 'loading' ? (
        <div className="mt-2 space-y-1.5">
          <div className="h-3.5 w-3/4 animate-pulse rounded bg-white/15" />
          <div className="h-3.5 w-1/2 animate-pulse rounded bg-white/10" />
        </div>
      ) : (
        <>
          <p key={currentLine} className="mt-1.5 line-clamp-2 font-display text-[17px] font-bold leading-snug text-white animate-fade-in">{currentLine}</p>
          {nextLine && <p className="mt-0.5 line-clamp-1 text-sm font-semibold text-white/45">{nextLine}</p>}
        </>
      )}
    </button>
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// Main NowPlayingView
// ─────────────────────────────────────────────────────────────────────────────
export function NowPlayingView() {
  injectNPStyles();
  const {
    current, isPlaying,
    repeat, shuffle, togglePlay, next, prev,
    seek, cycleRepeat, toggleShuffle, queue, index, jumpToQueueItem,
  } = usePlayer();
  const closeOverlay = useNowPlayingClose();
  const { navigate } = useNav();
  const { isLiked, toggle: toggleLike } = useLikes();

  const songLiked = isLiked(current?.id ?? '');
  const [lyricsOpen,      setLyricsOpen]      = useState(false);
  const [queueOpen,       setQueueOpen]       = useState(false);
  const isDesktop = useIsDesktop();

  // ── Lyrics — fetched in background by LyricsPrefetcher in App.tsx.
  //    useLyrics() reads from the same cache so result is instant when
  //    the panel opens (fetch already completed in the background).
  const { lines: lyricsLines, status: lyricsStatus } = useLyrics();

  // ── Escape key closes the overlay (desktop) ───────────────────────────────
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeOverlay();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [closeOverlay]);

  // ── Swipe gesture — left = next, right = prev ─────────────────────────────
  // swipeDir: direction the current card exits ('left' | 'right' | null)
  // enterDir: direction the new card enters from ('left' | 'right' | null)
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const swipeLocked = useRef(false);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    if (showLyrics || queueOpen) return;
    if (swipeLocked.current) return;

    const dx = e.changedTouches[0].clientX - touchStartX.current;
    const dy = e.changedTouches[0].clientY - touchStartY.current;
    touchStartX.current = null;
    touchStartY.current = null;

    // Only fire if horizontal swipe dominates and is > 50px
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;

    swipeLocked.current = true;
    if (dx < 0) next(); else prev(); // the carousel glides to the new cover
    setTimeout(() => { swipeLocked.current = false; }, 450);
  };

  // A song without lyrics never switches to the lyrics layout: the art stays put
  const noLyrics = lyricsStatus === 'none';
  const showLyrics = lyricsOpen && !noLyrics;
  const desktopLyrics = showLyrics && isDesktop;

  // Desktop: the art flies between the centre and the lyrics column. Its old box
  // is read during the render that switches layouts (the DOM is still the old one)
  // and the flight starts once the new layout is in place.
  const prevDesktopLyrics = useRef(desktopLyrics);
  const flyFrom = useRef<ReturnType<typeof snapshotArt>>(null);
  if (prevDesktopLyrics.current !== desktopLyrics) {
    prevDesktopLyrics.current = desktopLyrics;
    flyFrom.current = snapshotArt(NP_ART);
  }
  useLayoutEffect(() => {
    const from = flyFrom.current;
    flyFrom.current = null;
    if (from) flyFromBox(from, NP_ART, 560);
  }, [desktopLyrics]);

  const toggleLyrics = () => {
    if (!lyricsOpen && noLyrics) { toast('No lyrics for this song'); return; }
    setLyricsOpen(v => !v);
  };

  if (!current) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-ink-950 text-center">
        <p className="font-display text-lg text-ink-100">No song selected</p>
        <button onClick={closeOverlay} className="rounded-full bg-ink-700 px-4 py-2 text-sm text-ink-50 hover:bg-ink-600">
          Go back
        </button>
      </div>
    );
  }

  const controlsRow = (
          <div className="flex items-center justify-between">
            <button onClick={toggleShuffle} aria-label="Shuffle"
              className={`grid h-11 w-11 place-items-center rounded-full transition-colors
                ${shuffle ? 'text-brand-400' : 'text-white/55 hover:text-white'}`}>
              <Shuffle size={18} />
            </button>
            <button onClick={prev} aria-label="Previous"
              className="grid h-11 w-11 place-items-center rounded-full text-white
                transition-transform hover:scale-110 active:scale-95">
              <SkipBack size={26} className="fill-current" />
            </button>
            <button onClick={togglePlay} aria-label={isPlaying ? 'Pause' : 'Play'}
              className="grid h-14 w-14 place-items-center rounded-full bg-white text-ink-950
                shadow-xl transition-transform hover:scale-105 active:scale-95">
              {isPlaying
                ? <Pause size={24} className="fill-ink-950" />
                : <Play  size={24} className="fill-ink-950 translate-x-[1px]" />}
            </button>
            <button onClick={next} aria-label="Next"
              className="grid h-11 w-11 place-items-center rounded-full text-white
                transition-transform hover:scale-110 active:scale-95">
              <SkipForward size={26} className="fill-current" />
            </button>
            <button onClick={cycleRepeat} aria-label="Repeat"
              className={`grid h-11 w-11 place-items-center rounded-full transition-colors
                ${repeat !== 'off' ? 'text-brand-400' : 'text-white/55 hover:text-white'}`}>
              {repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
            </button>
          </div>
  );


  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-ink-950">

      {/* ── Background: the song's own artwork, blurred (falls back to its gradient) ── */}
      <div className="absolute inset-0 scale-125">
        <div className="absolute inset-0" style={{ background: gradientStyle(current.hue, current.hue2, 160) }} />
        {current.imageUrl && (
          <BlurBg key={current.imageUrl} src={imgSize(current.imageUrl, 50)} className="opacity-80 animate-fade-in" />
        )}
      </div>
      <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/55 to-black/80" />

      {/* ── Top bar ── */}
      <div
        className="relative z-10 flex shrink-0 items-center justify-between px-4 py-3 sm:py-4 lg:px-8 lg:py-5"
        style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}
      >
        <button
          onClick={closeOverlay}
          aria-label="Close"
          className="grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white sm:h-11 sm:w-11
            backdrop-blur transition-transform hover:scale-105 active:scale-95"
        >
          <ChevronDown size={20} />
        </button>

         <div className="min-w-0 flex-1 px-2 text-center">
           <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-white/50 sm:text-[11px]">
             {current.album ? <><span className="hidden min-[380px]:inline">Playing from </span>album</> : 'Now playing'}
           </p>
           <p className="line-clamp-1 text-xs font-semibold leading-tight text-white sm:text-sm">{current.album || current.artist}</p>
         </div>

        <div className="flex items-center gap-1">
          <button
            onClick={toggleLyrics}
            aria-label="Lyrics"
            aria-pressed={showLyrics}
            className={`grid h-10 w-10 place-items-center rounded-full backdrop-blur sm:h-11 sm:w-11
              transition-all hover:scale-105 active:scale-95
              ${showLyrics ? 'bg-brand-400/30 text-brand-300' : 'bg-white/10 text-white'}`}
          >
            <Mic2 size={16} />
          </button>
          <button
            onClick={() => setQueueOpen(true)}
            aria-label="Queue"
            className="grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white sm:h-11 sm:w-11
              backdrop-blur transition-all hover:scale-105 active:scale-95"
          >
            <ListMusic size={16} />
          </button>
          <button
            onClick={() => openSongMenu(current)}
            aria-label="More options"
            className="grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white sm:h-11 sm:w-11
              backdrop-blur transition-transform hover:scale-105 active:scale-95"
          >
            <MoreHorizontal size={20} />
          </button>
        </div>
      </div>

      {/* ── Desktop lyrics: artwork + controls left, big lyrics right (Apple Music style) ── */}
      {desktopLyrics && (
        <div className="relative z-10 grid min-h-0 flex-1 grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-10 px-12 pb-6 xl:px-20">
          <div className="flex min-h-0 flex-col items-center justify-center">
            <div className="w-full max-w-[400px]">
              <div className="relative aspect-square w-full">
                <div
                  className="lite-hide absolute -inset-4 rounded-3xl opacity-50 blur-2xl"
                  style={current.imageUrl
                    ? { backgroundImage: `url(${imgSize(current.imageUrl, 50)})`, backgroundSize: 'cover' }
                    : { background: `linear-gradient(135deg, hsl(${current.hue} 70% 45%), hsl(${current.hue2} 70% 30%))` }}
                />
                <div data-np-art className={`relative h-full w-full overflow-hidden rounded-xl shadow-2xl ring-1 ring-white/10 transition-transform duration-700 ${isPlaying ? 'scale-100' : 'scale-[0.95]'}`}>
                  <Artwork title={current.title} hue={current.hue} hue2={current.hue2} imageUrl={current.imageUrl} className="h-full w-full" rounded="rounded-xl" hiRes />
                </div>
              </div>
              <div className="mt-8 flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-lg font-semibold text-white">{current.title}</p>
                  <button
                    onClick={() => openArtist(current.artist, navigate)}
                    className="block max-w-full truncate text-left text-[15px] text-white/60 hover:text-white hover:underline"
                  >
                    {current.artist}
                  </button>
                </div>
                <button
                  onClick={() => toggleLike(current)}
                  aria-label={songLiked ? 'Unlike' : 'Like'}
                  className={`grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 transition-colors ${songLiked ? 'text-accent-400' : 'text-white/80 hover:text-white'}`}
                >
                  <Heart size={18} className={songLiked ? 'fill-accent-400' : ''} />
                </button>
                <button
                  onClick={() => openSongMenu(current)}
                  aria-label="More options"
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 text-white/80 hover:text-white"
                >
                  <MoreHorizontal size={18} />
                </button>
              </div>
              <div className="mt-5 space-y-3">
                <SeekBar seek={seek} songDuration={current.duration} />
                {controlsRow}
              </div>
            </div>
          </div>
          <div className="min-h-0">
            <LyricsPanel
              seek={seek}
              lyricsLines={lyricsLines}
              lyricsStatus={lyricsStatus}
              songTitle={current.title}
              artist={current.artist}
              imageUrl={current.imageUrl}
              variant="desktop"
            />
          </div>
        </div>
      )}

      {/* ── Body ── */}
      <div
        className={`relative min-h-0 flex-1 flex-col items-center justify-center gap-3
          px-4 sm:gap-4 sm:px-8 lg:px-16 ${desktopLyrics ? 'hidden' : 'flex'}`}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >

        {/* LyricsPanel subscribes to position internally — keeps body from re-rendering at 60fps */}
        {showLyrics && !desktopLyrics && (
          <div className="absolute inset-0 z-10">
            <LyricsPanel
              seek={seek}
              lyricsLines={lyricsLines}
              lyricsStatus={lyricsStatus}
              songTitle={current.title}
              artist={current.artist}
              imageUrl={current.imageUrl}
            />
          </div>
        )}

        {/* Swipeable card — artwork carousel + title */}
        <div className="flex w-full flex-col items-center gap-3 sm:gap-4">
        <div className={`relative w-full transition-opacity duration-300 ease-out
          ${showLyrics ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
          <ArtCarousel queue={queue} index={index} isPlaying={isPlaying} onPrev={prev} onNext={next} />
        </div>

        {/* Title + like — hidden when lyrics open */}
        <div className={`mt-3 flex items-start justify-between gap-3 px-0.5 ${ART_SIZE}
          transition-all duration-300
          ${showLyrics ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
           <div className="min-w-0">
             <h1 className="line-clamp-2 break-words font-display text-xl font-bold leading-tight text-white sm:text-2xl">
               {current.title}
             </h1>
             <button
               onClick={() => openArtist(current.artist, navigate)}
               className="mt-0.5 line-clamp-1 break-words text-left text-[15px] leading-snug text-white/65 underline-offset-2 hover:text-white hover:underline"
             >
               {current.artist}
             </button>
           </div>
          <button
            onClick={() => current && toggleLike(current)}
            aria-label={songLiked ? 'Unlike' : 'Like'}
            className={`grid h-11 w-11 shrink-0 place-items-center rounded-full transition-colors
              ${songLiked ? 'text-accent-400' : 'text-white/70 hover:text-white'}`}
          >
            <Heart size={22} className={songLiked ? 'fill-accent-400' : ''} />
          </button>
        </div>
        </div>{/* end swipeable card */}
      </div>

      {/* ── Transport ── */}
      <div
        className={`relative z-10 shrink-0 px-4 pt-1 sm:px-8 lg:px-16 ${desktopLyrics ? 'hidden' : ''}`}
        style={{ paddingBottom: 'max(20px, env(safe-area-inset-bottom, 20px))' }}
      >
        <div className={`mx-auto space-y-2 sm:space-y-3 ${ART_SIZE}`}>
          {/* SeekBar subscribes to position internally */}
          <SeekBar seek={seek} songDuration={current.duration} />
          {controlsRow}
          {!showLyrics && (
            <LyricsPreview lines={lyricsLines} status={lyricsStatus} onOpen={() => setLyricsOpen(true)} />
          )}
        </div>
      </div>

      {/* ── Overlays ── */}

      {queueOpen && (
        <QueueDrawer
          queue={queue}
          currentIndex={index}
          onPlay={id => { jumpToQueueItem(id); }}
          onClose={() => setQueueOpen(false)}
        />
      )}
    </div>
  );
}

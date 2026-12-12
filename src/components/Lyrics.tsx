import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Mic2 } from 'lucide-react';
import type { LyricLine } from '../lyrics';
import type { LyricsFetchStatus } from '../lyricsApi';

export type LyricsProps = {
  lines:      LyricLine[];
  position:   number;
  status:     LyricsFetchStatus;
  onSeek:     (t: number) => void;
  songTitle?: string;
  artist?:    string;
  imageUrl?:  string;
  /** desktop = big text, active line mid-panel, no header (Apple Music on Mac) */
  variant?:   'mobile' | 'desktop';
};

/** A gap this long (seconds) between lines shows the "• • •" interlude dots. */
const INTERLUDE_MIN_GAP = 6;
/** Pause auto-scroll this long after the user scrolls by hand. */
const USER_SCROLL_PAUSE_MS = 4000;

const FONT_FAMILY = '"Sora", "Plus Jakarta Sans", system-ui, sans-serif';

// ─── Interlude dots (instrumental breaks) ────────────────────────────────────
const Interlude = memo(function Interlude({ progress, active }: { progress: number; active: boolean }) {
  return (
    <div className="flex h-10 items-center gap-2.5 sm:h-12" aria-label="Instrumental">
      {[0, 1, 2].map(i => {
        const f = active ? Math.min(1, Math.max(0, progress * 3 - i)) : 0;
        return (
          <span
            key={i}
            className="h-3 w-3 rounded-full transition-transform duration-300 sm:h-3.5 sm:w-3.5"
            style={{
              background: `rgba(255,255,255,${0.25 + f * 0.75})`,
              transform: active ? `scale(${0.85 + f * 0.35})` : 'scale(0.85)',
            }}
          />
        );
      })}
    </div>
  );
});

// ─── States ───────────────────────────────────────────────────────────────────
const LoadingState = ({ desktop = false }: { desktop?: boolean }) => (
  // Skeleton only (no spinner): lyric-shaped bars that gently pulse
  <div className={`flex h-full flex-col justify-center gap-5 ${desktop ? 'pr-6' : 'px-5 sm:px-10'}`} aria-label="Loading lyrics" role="status">
    {[78, 92, 60, 85, 70, 50].map((w, i) => (
      <div key={i} className={`animate-pulse rounded-xl bg-white/[0.09] ${desktop ? 'h-10' : 'h-7 sm:h-8'}`}
        style={{ width: `${w}%`, animationDelay: `${i * 0.12}s`, opacity: 1 - i * 0.12 }} />
    ))}
  </div>
);

const NoLyrics = ({ songTitle }: { songTitle?: string }) => (
  <div className="flex h-full flex-col items-center justify-center gap-4 px-10 text-center">
    <div className="grid h-16 w-16 place-items-center rounded-full bg-white/[0.08]">
      <Mic2 size={24} className="text-white/50" />
    </div>
    <div className="space-y-1">
      <p className="font-display text-lg font-bold text-white/80">No lyrics for this one</p>
      <p className="text-sm text-white/45">{songTitle ? `"${songTitle}" — just enjoy the music` : 'Just enjoy the music'}</p>
    </div>
  </div>
);

// ─── Main ─────────────────────────────────────────────────────────────────────

type Row =
  | { kind: 'line'; idx: number; t: number; end: number; text: string }
  | { kind: 'gap'; idx: number; t: number; end: number };

export const Lyrics = memo(function Lyrics({ lines, position, status, onSeek, songTitle, artist, imageUrl, variant = 'mobile' }: LyricsProps) {
  const desktop = variant === 'desktop';
  const synced = status === 'synced';
  const scrollRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Array<HTMLElement | null>>([]);
  const userScrollUntil = useRef(0);
  const [followPaused, setFollowPaused] = useState(false);

  // Build display rows: lyric lines + interlude rows for long instrumental gaps
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const text = lines.filter(l => synced || l.text.trim());
    if (synced && text.length && text[0].t > INTERLUDE_MIN_GAP) {
      out.push({ kind: 'gap', idx: 0, t: 0, end: text[0].t });
    }
    text.forEach((l, i) => {
      const next = text[i + 1];
      const end = next ? next.t : l.t + 5;
      if (!l.text.trim()) {
        if (synced) out.push({ kind: 'gap', idx: out.length, t: l.t, end });
        return;
      }
      out.push({ kind: 'line', idx: out.length, t: l.t, end, text: l.text.trim() });
      // Long silence after this line → show dots once the line has had ~4s
      if (synced && next && next.t - l.t > INTERLUDE_MIN_GAP + 4 && next.text.trim()) {
        out.push({ kind: 'gap', idx: out.length + 1, t: l.t + 4, end: next.t });
      }
    });
    return out.map((r, i) => ({ ...r, idx: i }));
  }, [lines, synced]);

  const activeIndex = useMemo(() => {
    if (!synced) return -1;
    let idx = -1;
    for (let i = 0; i < rows.length; i++) {
      if (position + 0.15 >= rows[i].t) idx = i;
      else break;
    }
    return idx;
  }, [rows, position, synced]);

  // Keep the active line near the top of the panel (Apple Music style)
  const scrollToActive = useCallback((smooth = true) => {
    const box = scrollRef.current;
    const el = rowRefs.current[activeIndex];
    if (!box || !el) return;
    const top = el.offsetTop - box.clientHeight * (desktop ? 0.34 : 0.12);
    box.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
  }, [activeIndex, desktop]);

  useEffect(() => {
    if (!synced || activeIndex < 0) return;
    if (Date.now() < userScrollUntil.current) return;
    scrollToActive(true);
  }, [activeIndex, synced, scrollToActive]);

  // Jump straight to the right place when the panel opens / song changes
  useEffect(() => {
    if (synced) requestAnimationFrame(() => scrollToActive(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  const onUserScroll = () => {
    userScrollUntil.current = Date.now() + USER_SCROLL_PAUSE_MS;
    if (synced && !followPaused) setFollowPaused(true);
  };

  useEffect(() => {
    if (!followPaused) return;
    const t = setInterval(() => {
      if (Date.now() >= userScrollUntil.current) { setFollowPaused(false); scrollToActive(true); }
    }, 500);
    return () => clearInterval(t);
  }, [followPaused, scrollToActive]);

  if (status === 'loading' || status === 'idle') return <LoadingState desktop={desktop} />;
  if (status === 'none' || !rows.length) return <NoLyrics songTitle={songTitle} />;

  return (
    <div className="relative flex h-full w-full flex-col">
      {/* Compact song header */}
      {!desktop && (songTitle || imageUrl) && (
        <div className="flex w-full shrink-0 items-center gap-3 px-5 pb-2 pt-1 sm:mx-auto sm:max-w-[47rem] sm:px-10">
          {imageUrl && <img src={imageUrl} alt="" className="h-12 w-12 rounded-md object-cover shadow-lg ring-1 ring-white/10" />}
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold text-white">{songTitle}</p>
            {artist && <p className="truncate text-[13px] text-white/60">{artist}</p>}
          </div>
          {!synced && (
            <span className="ml-auto shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-white/60">
              Not synced
            </span>
          )}
        </div>
      )}

      {/* Scrolling lyrics */}
      <div
        ref={scrollRef}
        onWheel={onUserScroll}
        onTouchMove={onUserScroll}
        className={`no-scrollbar relative min-h-0 flex-1 overflow-y-auto overscroll-contain ${desktop ? "pr-6" : "px-5 sm:px-10"}`}
        style={{
          WebkitMaskImage: desktop
            ? 'linear-gradient(180deg, transparent 0%, #000 22%, #000 80%, transparent 100%)'
            : 'linear-gradient(180deg, transparent 0%, #000 7%, #000 78%, transparent 100%)',
          maskImage: desktop
            ? 'linear-gradient(180deg, transparent 0%, #000 22%, #000 80%, transparent 100%)'
            : 'linear-gradient(180deg, transparent 0%, #000 7%, #000 78%, transparent 100%)',
        }}
      >
        <div className={desktop ? "max-w-4xl pb-[55vh] pt-[30vh]" : "mx-auto max-w-2xl pb-[60vh] pt-[8vh]"}>
          {rows.map((row, i) => {
            const isActive = i === activeIndex;
            const isPast = synced && i < activeIndex;
            const progress = isActive ? Math.min(1, Math.max(0, (position - row.t) / Math.max(0.5, row.end - row.t))) : 0;

            if (row.kind === 'gap') {
              // Hide interlude rows unless they are current (keeps the list tidy)
              if (!isActive) return <div key={i} ref={el => { rowRefs.current[i] = el; }} />;
              return (
                <div key={i} ref={el => { rowRefs.current[i] = el; }} className="py-2 sm:py-3">
                  <Interlude progress={progress} active />
                </div>
              );
            }

            // Apple Music look: current line crisp white, others soft grey and
            // increasingly blurred the further they are (sharp while browsing).
            const dist = activeIndex < 0 ? i + 1 : Math.abs(i - activeIndex);
            const opacity = !synced ? 0.9 : isActive ? 1 : isPast ? (desktop ? 0.2 : 0.28) : Math.max(0.2, (desktop ? 0.42 : 0.5) - (dist - 1) * 0.06);
            // Blur only lines near the current one (blurring dozens of lines is costly on phones)
            const blur = !synced || followPaused || isActive || dist > 8 ? 0
              : desktop ? Math.min(5, dist <= 1 ? 1.6 : 1.6 + (dist - 1) * 1.1)
              : Math.min(3, dist <= 1 ? 0.4 : dist * 0.7);
            return (
              <button
                key={i}
                ref={el => { rowRefs.current[i] = el; }}
                type="button"
                disabled={!synced}
                onClick={() => { userScrollUntil.current = 0; setFollowPaused(false); onSeek(row.t); }}
                className={`block w-full origin-left rounded-xl text-left transition-[opacity,transform,filter] duration-700 ease-out ${desktop ? 'py-5' : 'py-2.5 sm:py-3'}`}
                style={{
                  fontFamily: FONT_FAMILY,
                  fontWeight: 800,
                  fontSize: desktop ? 'clamp(2.2rem, 2.3vw + 1rem, 3.6rem)' : 'clamp(1.5rem, 2.2vw + 1rem, 2.25rem)',
                  lineHeight: desktop ? 1.18 : 1.22,
                  letterSpacing: '-0.015em',
                  color: '#fff',
                  opacity,
                  filter: blur ? `blur(${blur}px)` : 'none',
                  transform: isActive ? 'scale(1)' : 'scale(0.98)',
                  textShadow: isActive ? '0 0 24px rgba(255,255,255,0.18)' : 'none',
                }}
              >
                {row.text}
              </button>
            );
          })}
          {synced && <p className="mt-10 text-xs font-medium text-white/35">Lyrics provided by LRCLIB</p>}
        </div>
      </div>

      {/* Back to the current line after manual scrolling */}
      {followPaused && activeIndex >= 0 && (
        <button
          onClick={() => { userScrollUntil.current = 0; setFollowPaused(false); scrollToActive(true); }}
          className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-ink-950 shadow-xl animate-fade-in"
        >
          <ArrowDown size={14} /> Back to current line
        </button>
      )}
    </div>
  );
});

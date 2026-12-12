import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Loader2, Mic2 } from 'lucide-react';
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
};

/** A gap this long (seconds) between lines shows the "• • •" interlude dots. */
const INTERLUDE_MIN_GAP = 6;
/** Pause auto-scroll this long after the user scrolls by hand. */
const USER_SCROLL_PAUSE_MS = 4000;

const FONT_FAMILY = '"Sora", "Plus Jakarta Sans", system-ui, sans-serif';

// ─── Karaoke line: words fill in white as the line is sung ───────────────────
// Word timing isn't in LRC files, so each word gets a share of the line's time
// proportional to its length. Good enough to feel "live" without being jumpy.
const ActiveWords = memo(function ActiveWords({ text, progress }: { text: string; progress: number }) {
  const words = useMemo(() => text.split(/(\s+)/), [text]);
  const total = useMemo(() => words.reduce((n, w) => n + (w.trim() ? w.length : 0), 0) || 1, [words]);

  let acc = 0;
  return (
    <>
      {words.map((w, i) => {
        if (!w.trim()) return <span key={i}>{w}</span>;
        const start = acc / total;
        acc += w.length;
        const end = acc / total;
        const fill = progress <= start ? 0 : progress >= end ? 1 : (progress - start) / (end - start);
        return (
          <span
            key={i}
            style={{
              backgroundImage: `linear-gradient(90deg, #fff ${fill * 100}%, rgba(255,255,255,0.42) ${fill * 100}%)`,
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              color: 'transparent',
              textShadow: fill > 0 ? '0 0 22px rgba(255,255,255,0.25)' : 'none',
            }}
          >
            {w}
          </span>
        );
      })}
    </>
  );
});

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
const LoadingState = () => (
  <div className="flex h-full flex-col justify-center gap-4 px-6 sm:px-10">
    <Loader2 size={22} className="mb-2 animate-spin text-white/40" />
    {[72, 88, 54, 80, 62].map((w, i) => (
      <div key={i} className="h-6 animate-pulse rounded-lg bg-white/[0.08] sm:h-8"
        style={{ width: `${w}%`, animationDelay: `${i * 0.08}s` }} />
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

export const Lyrics = memo(function Lyrics({ lines, position, status, onSeek, songTitle, artist, imageUrl }: LyricsProps) {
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

  // Keep the active line about a third of the way down the panel
  const scrollToActive = useCallback((smooth = true) => {
    const box = scrollRef.current;
    const el = rowRefs.current[activeIndex];
    if (!box || !el) return;
    const top = el.offsetTop - box.clientHeight * 0.32;
    box.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
  }, [activeIndex]);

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

  if (status === 'loading' || status === 'idle') return <LoadingState />;
  if (status === 'none' || !rows.length) return <NoLyrics songTitle={songTitle} />;

  return (
    <div className="relative flex h-full w-full flex-col">
      {/* Compact song header */}
      {(songTitle || imageUrl) && (
        <div className="flex shrink-0 items-center gap-3 px-5 pb-2 pt-1 sm:px-10">
          {imageUrl && <img src={imageUrl} alt="" className="h-11 w-11 rounded-lg object-cover shadow-lg" />}
          <div className="min-w-0">
            <p className="truncate font-display text-[15px] font-bold text-white">{songTitle}</p>
            {artist && <p className="truncate text-xs font-medium text-white/60">{artist}</p>}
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
        className="no-scrollbar relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 sm:px-10"
        style={{
          WebkitMaskImage: 'linear-gradient(180deg, transparent 0%, #000 9%, #000 82%, transparent 100%)',
          maskImage: 'linear-gradient(180deg, transparent 0%, #000 9%, #000 82%, transparent 100%)',
        }}
      >
        <div className="mx-auto max-w-3xl pb-[45vh] pt-[18vh]">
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

            const opacity = !synced ? 0.85 : isActive ? 1 : isPast ? 0.32 : 0.5;
            return (
              <button
                key={i}
                ref={el => { rowRefs.current[i] = el; }}
                type="button"
                disabled={!synced}
                onClick={() => { userScrollUntil.current = 0; setFollowPaused(false); onSeek(row.t); }}
                className="block w-full origin-left rounded-xl py-2 text-left transition-[opacity,transform] duration-500 ease-out enabled:hover:opacity-90 sm:py-3"
                style={{
                  fontFamily: FONT_FAMILY,
                  fontWeight: 800,
                  fontSize: synced ? 'clamp(1.55rem, 3.4vw + 0.5rem, 2.6rem)' : 'clamp(1.15rem, 2vw + 0.6rem, 1.7rem)',
                  lineHeight: 1.25,
                  letterSpacing: '-0.02em',
                  color: '#fff',
                  opacity,
                  transform: isActive ? 'scale(1)' : 'scale(0.97)',
                }}
              >
                {isActive ? <ActiveWords text={row.text} progress={progress} /> : row.text}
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

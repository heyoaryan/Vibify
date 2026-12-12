import {
  Heart, ListMusic, Maximize2, Pause, Play,
  Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume1, Volume2, VolumeX,
} from 'lucide-react';
import { memo } from 'react';
import { usePlayer, usePlayback } from '../player';
import { useNav } from '../nav';
import { useLikes } from '../likes';
import { formatTime, imgSize } from '../lib';
import { Artwork } from './Artwork';
import { SeekSlider, VolumeSlider } from './Sliders';

/** Thin progress line along the top of the mobile bar (own 60fps subscription). */
const MiniProgress = memo(function MiniProgress({ fallback }: { fallback: number }) {
  const { position, duration } = usePlayback();
  const d = duration || fallback || 1;
  return (
    <div className="absolute inset-x-3 top-0 h-[2px] overflow-hidden rounded-full bg-white/10 lg:hidden">
      <div className="h-full rounded-full bg-brand-400" style={{ width: `${Math.min(100, (position / d) * 100)}%` }} />
    </div>
  );
});

/** Desktop seek row: time · slider · time */
const DesktopSeek = memo(function DesktopSeek({ fallback }: { fallback: number }) {
  const { seek } = usePlayer();
  const { position, duration } = usePlayback();
  const d = duration || fallback;
  return (
    <div className="flex w-full items-center gap-2.5">
      <span className="w-10 shrink-0 text-right text-[11px] tabular-nums text-ink-300">{formatTime(position)}</span>
      <div className="min-w-0 flex-1"><SeekSlider value={position} max={d} onSeek={seek} ariaLabel="Seek" /></div>
      <span className="w-10 shrink-0 text-[11px] tabular-nums text-ink-300">{formatTime(d)}</span>
    </div>
  );
});

export const PlayerBar = memo(function PlayerBar() {
  const {
    current, isPlaying, repeat, shuffle, volume, muted,
    togglePlay, next, prev, cycleRepeat, toggleShuffle, setVolume, toggleMute,
  } = usePlayer();
  const { navigate } = useNav();
  const { isLiked, toggle: toggleLike } = useLikes();

  // Hide the bar entirely when nothing has been queued/played yet
  if (!current) return null;

  const songLiked = isLiked(current.id);
  const repeatActive = repeat !== 'off';
  const openNowPlaying = () => navigate({ name: 'nowplaying' });
  const VolIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <div className="relative z-30 px-2 pb-1 sm:px-3 sm:pb-2 lg:flex lg:justify-center lg:px-6 lg:pb-4">
      <div
        className="glass-strong relative flex w-full items-center gap-2 overflow-hidden rounded-xl px-2 py-1.5
          sm:gap-3 sm:rounded-2xl sm:px-3 sm:py-2
          lg:max-w-[920px] lg:gap-5 lg:rounded-[22px] lg:px-4 lg:py-2.5 lg:shadow-[0_18px_50px_-12px_rgba(0,0,0,0.75)] lg:ring-1 lg:ring-white/10"
      >
        {/* Artwork-tinted glow behind the card */}
        {current.imageUrl && (
          <img src={imgSize(current.imageUrl, 50)} alt="" aria-hidden
            className="pointer-events-none absolute -left-10 top-1/2 h-40 w-40 -translate-y-1/2 scale-150 object-cover opacity-25 blur-3xl" />
        )}
        <MiniProgress fallback={current.duration} />

        {/* Left: artwork + info */}
        <div className="relative flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3 lg:w-[30%] lg:flex-none">
          <button
            onClick={openNowPlaying}
            aria-label="Open now playing"
            className="group relative grid min-h-[44px] min-w-[44px] shrink-0 place-items-center"
          >
            <Artwork
              title={current.title} hue={current.hue} hue2={current.hue2} imageUrl={current.imageUrl}
              className="h-10 w-10 shadow-md sm:h-11 sm:w-11 lg:h-14 lg:w-14" rounded="rounded-lg"
            />
            <div className="absolute inset-0 grid place-items-center rounded-lg bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
              <Maximize2 size={14} className="text-white" />
            </div>
          </button>
          <button onClick={openNowPlaying} aria-label="Open now playing" className="min-w-0 flex-1 text-left">
            <p className="truncate text-[13px] font-semibold leading-snug text-ink-50 sm:text-sm">{current.title}</p>
            <p className="mt-0.5 truncate text-[11px] leading-tight text-ink-300 sm:text-xs">{current.artist}</p>
          </button>
        </div>

        {/* Center: controls (+ seek row on desktop) */}
        <div className="relative flex shrink-0 flex-col items-center lg:min-w-0 lg:flex-1 lg:gap-1">
          <div className="flex items-center gap-0 sm:gap-1 lg:gap-3">
            <button onClick={toggleShuffle} aria-label="Shuffle"
              className={`hidden rounded-full p-2 transition-colors sm:block ${shuffle ? 'text-brand-400' : 'text-ink-300 hover:text-ink-50'}`}>
              <Shuffle size={16} />
            </button>
            <button onClick={prev} aria-label="Previous"
              className="grid h-11 w-11 place-items-center rounded-full text-ink-100 transition hover:text-ink-50 active:scale-95 lg:h-9 lg:w-9">
              <SkipBack size={19} className="fill-current" />
            </button>
            <button onClick={togglePlay} aria-label={isPlaying ? 'Pause' : 'Play'}
              className="grid h-11 w-11 place-items-center rounded-full bg-ink-50 text-ink-950 shadow-lg transition-transform hover:scale-105 active:scale-95 sm:h-10 sm:w-10">
              {isPlaying ? <Pause size={18} className="fill-ink-950" /> : <Play size={18} className="translate-x-[1px] fill-ink-950" />}
            </button>
            <button onClick={next} aria-label="Next"
              className="grid h-11 w-11 place-items-center rounded-full text-ink-100 transition hover:text-ink-50 active:scale-95 lg:h-9 lg:w-9">
              <SkipForward size={19} className="fill-current" />
            </button>
            <button onClick={cycleRepeat} aria-label="Repeat"
              className={`hidden rounded-full p-2 transition-colors sm:block ${repeatActive ? 'text-brand-400' : 'text-ink-300 hover:text-ink-50'}`}>
              {repeat === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}
            </button>
          </div>
          <div className="hidden w-full max-w-[420px] lg:block">
            <DesktopSeek fallback={current.duration} />
          </div>
        </div>

        {/* Right (desktop): like, queue, volume */}
        <div className="relative hidden items-center justify-end gap-1 lg:flex lg:w-[30%]">
          <button onClick={() => toggleLike(current)} aria-label={songLiked ? 'Unlike' : 'Like'}
            className={`rounded-full p-2 transition-colors ${songLiked ? 'text-accent-400' : 'text-ink-300 hover:text-ink-50'}`}>
            <Heart size={17} className={songLiked ? 'fill-accent-400' : ''} />
          </button>
          <button onClick={openNowPlaying} aria-label="Open queue and now playing"
            className="rounded-full p-2 text-ink-300 transition-colors hover:text-ink-50">
            <ListMusic size={17} />
          </button>
          <button onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'}
            className="rounded-full p-2 text-ink-300 transition-colors hover:text-ink-50">
            <VolIcon size={17} />
          </button>
          <VolumeSlider value={muted ? 0 : volume} onChange={setVolume} />
        </div>

        {/* Like (tablet only) */}
        <button onClick={() => toggleLike(current)} aria-label={songLiked ? 'Unlike' : 'Like'}
          className={`relative hidden shrink-0 rounded-full p-2 transition-colors md:block lg:hidden ${songLiked ? 'text-accent-400' : 'text-ink-300 hover:text-ink-50'}`}>
          <Heart size={16} className={songLiked ? 'fill-accent-400' : ''} />
        </button>
      </div>
    </div>
  );
});

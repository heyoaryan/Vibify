import { memo, useEffect, useState } from 'react';
import { ChevronRight, Pause, Play } from 'lucide-react';
import type { Song } from '../types';
import { getCollection, originalsFirst, searchCollections, type Collection } from '../saavn';
import { usePlayer } from '../player';
import { useNav } from '../nav';
import { formatTime, imgSize } from '../lib';
import { Artwork } from './Artwork';

type Spot = { artist: Collection; songs: Song[] };
const _cache = new Map<string, Spot | null>();

/**
 * Artist spotlight: the listener's favourite artist (or a trending one) with
 * their photo, a play button and their top songs.
 */
export const ArtistSpotlight = memo(function ArtistSpotlight({ artistName }: { artistName: string }) {
  const { playSongs, current, isPlaying, togglePlay } = usePlayer();
  const { navigate } = useNav();
  const primary = artistName.split(',')[0].trim();
  const [spot, setSpot] = useState<Spot | null | undefined>(_cache.get(primary));

  useEffect(() => {
    if (!primary || _cache.has(primary)) { setSpot(_cache.get(primary) ?? null); return; }
    let alive = true;
    (async () => {
      const { artists } = await searchCollections(primary);
      const artist = artists.find(a => a.name.toLowerCase() === primary.toLowerCase()) ?? artists[0];
      if (!artist) { _cache.set(primary, null); if (alive) setSpot(null); return; }
      const page = await getCollection('artist', artist.id);
      const result = page && page.songs.length ? { artist: { ...artist, imageUrl: page.imageUrl || artist.imageUrl }, songs: originalsFirst(page.songs).slice(0, 5) } : null;
      _cache.set(primary, result);
      if (alive) setSpot(result);
    })().catch(() => { if (alive) setSpot(null); });
    return () => { alive = false; };
  }, [primary]);

  if (spot === undefined) {
    return <div className="h-72 animate-pulse rounded-3xl bg-white/[0.04]" />;
  }
  if (!spot) return null;

  const { artist, songs } = spot;
  const playingHere = !!current && songs.some(s => s.id === current.id);
  const playAll = () => (playingHere ? togglePlay() : playSongs(songs, songs[0].id));

  return (
    <section className="relative overflow-hidden rounded-3xl border border-white/[0.06]">
      {/* Artist-photo tinted background */}
      {artist.imageUrl && (
        <img src={imgSize(artist.imageUrl, 50)} alt="" aria-hidden
          className="pointer-events-none absolute inset-0 h-full w-full scale-150 object-cover opacity-50 blur-3xl" />
      )}
      <div className="absolute inset-0 bg-gradient-to-br from-black/30 via-ink-950/70 to-ink-950/95" />

      <div className="relative grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center lg:gap-10 lg:p-9">
        {/* Artist */}
        <div className="flex items-center gap-5 lg:flex-col lg:items-start">
          <div className="relative h-28 w-28 shrink-0 overflow-hidden rounded-full shadow-2xl ring-4 ring-white/10 sm:h-36 sm:w-36 lg:h-48 lg:w-48">
            {artist.imageUrl
              ? <img src={artist.imageUrl} alt={artist.name} className="h-full w-full object-cover" />
              : <div className="grid h-full w-full place-items-center bg-white/10 font-display text-4xl font-bold text-white">{artist.name[0]}</div>}
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-brand-300">Artist spotlight</p>
            <h2 className="mt-1 font-display text-2xl font-bold leading-tight text-white sm:text-3xl lg:text-4xl">{artist.name}</h2>
            <div className="mt-4 flex flex-wrap gap-2">
              <button onClick={playAll}
                className="flex items-center gap-2 rounded-full bg-brand-400 px-5 py-2.5 text-sm font-bold text-ink-950 shadow-glow transition hover:scale-105 active:scale-95">
                {playingHere && isPlaying ? <Pause size={16} className="fill-ink-950" /> : <Play size={16} className="translate-x-[1px] fill-ink-950" />}
                {playingHere && isPlaying ? 'Pause' : 'Play'}
              </button>
              <button onClick={() => navigate({ name: 'collection', kind: 'artist', id: artist.id, title: artist.name })}
                className="flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/[0.12]">
                View artist <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </div>

        {/* Top songs */}
        <div>
          <p className="mb-2 text-sm font-bold text-white/80">Top songs</p>
          <ol className="space-y-0.5">
            {songs.map((s, i) => {
              const isCurrent = current?.id === s.id;
              return (
                <li key={s.id}>
                  <button onClick={() => (isCurrent ? togglePlay() : playSongs(songs, s.id))}
                    className={`group flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-white/[0.08] ${isCurrent ? 'bg-white/[0.08]' : ''}`}>
                    <span className={`w-5 shrink-0 text-center font-display text-sm font-bold tabular-nums ${isCurrent ? 'text-brand-300' : 'text-white/45'}`}>{i + 1}</span>
                    <Artwork title={s.title} hue={s.hue} hue2={s.hue2} imageUrl={s.imageUrl} className="h-11 w-11 shrink-0" rounded="rounded-lg" />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-sm font-semibold ${isCurrent ? 'text-brand-300' : 'text-white'}`}>{s.title}</span>
                      <span className="block truncate text-xs text-white/55">{s.album && s.album !== s.title ? s.album : s.artist}</span>
                    </span>
                    <span className="hidden text-xs tabular-nums text-white/45 sm:block">{formatTime(s.duration)}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
});

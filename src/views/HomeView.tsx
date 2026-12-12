import { Clock, Flame, Loader2, Pause, Play, Sparkles, Wand2 } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useRecentlyPlayed } from '../history';
import { useCurrentUser } from '../auth';

import { usePlayer } from '../player';
import type { Song } from '../types';
import { Artwork } from '../components/Artwork';
import { SongRowCard } from '../components/Cards';
import { getTrendingSongs, getNewReleases, getArtistSongs, searchSongs, getSongDetails, getHomeFeed, dedupeSongs, uniqueArt, resolveOriginals, type Collection } from '../saavn';
import { CollectionShelf } from '../components/CollectionCard';

const YEAR = new Date().getFullYear();
import { getRecommendations } from '../recommendations';

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return 'Good night';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

function SkeletonRow() {
  return (
    <div className="flex items-center gap-3 p-2">
      <div className="h-12 w-12 shrink-0 animate-pulse rounded-lg bg-ink-700" />
      <div className="flex-1 space-y-2">
        <div className="h-3 w-3/4 animate-pulse rounded bg-ink-700" />
        <div className="h-2.5 w-1/2 animate-pulse rounded bg-ink-800" />
      </div>
    </div>
  );
}


function SkeletonAlbum() {
  return (
    <div className="w-36 shrink-0 rounded-2xl border border-white/5 bg-white/[0.03] p-3 sm:w-40 lg:w-44">
      <div className="aspect-square w-full animate-pulse rounded-xl bg-ink-700" />
      <div className="mt-3 space-y-2">
        <div className="h-3 w-3/4 animate-pulse rounded bg-ink-700" />
        <div className="h-2.5 w-1/2 animate-pulse rounded bg-ink-800" />
      </div>
    </div>
  );
}

/** Unique songs, original-album versions preferred (own artwork, not compilation covers). */
function dedupe(songs: Song[]): Song[] {
  return uniqueArt(dedupeSongs(songs));
}

// ── Made For You moods ────────────────────────────────────────────────────────
const MOODS = [
  { label: 'Chill Vibes',   sub: 'Lo-fi & mellow',        query: 'chill lofi hindi',          hue: 205, hue2: 245, icon: '🌙' },
  { label: 'Heartbreak',    sub: 'Sad & soulful',         query: 'sad breakup hindi songs',   hue: 350, hue2: 320, icon: '💔' },
  { label: 'Party Mode',    sub: 'Bollywood bangers',     query: 'party songs bollywood',     hue: 30,  hue2: 10,  icon: '🎉' },
  { label: 'Road Trip',     sub: 'Songs for the highway', query: 'road trip songs hindi',     hue: 165, hue2: 195, icon: '🚗' },
  { label: 'Late Night',    sub: 'After-hours feels',     query: 'late night hindi songs',    hue: 260, hue2: 285, icon: '🌃' },
  { label: 'Morning Fresh', sub: 'Bright & upbeat',       query: 'happy morning songs hindi', hue: 45,  hue2: 85,  icon: '☀️' },
];

// ── Module-level cache so navigating away and back is instant ────────────────
type HomeCache = {
  quickPicks: Song[];
  trending:   Song[];
  releases:   Song[];
  madeForYou: Song[];
  spotlight:  Song | null;
  forYou:     Song[];
};
let _homeCache: HomeCache | null = null;

export const HomeView = memo(function HomeView() {
  const { playSongs, current, isPlaying, togglePlay } = usePlayer();
  const historyPlays = useRecentlyPlayed();
  const user = useCurrentUser();
  const firstName = user.isGuest ? '' : user.name.split(' ')[0];

  const [quickPicks, setQuickPicks]   = useState<Song[]>(_homeCache?.quickPicks ?? []);
  const [trending, setTrending]       = useState<Song[]>(_homeCache?.trending ?? []);
  const [releases, setReleases]       = useState<Song[]>(_homeCache?.releases ?? []);
  const [madeForYou, setMadeForYou]   = useState<Song[]>(_homeCache?.madeForYou ?? []);
  const [spotlight, setSpotlight]     = useState<Song | null>(_homeCache?.spotlight ?? null);
  const [forYou, setForYou]           = useState<Song[]>(_homeCache?.forYou ?? []);
  const [loading, setLoading]         = useState(_homeCache === null);
  const [feed, setFeed] = useState<{ charts: Collection[]; newAlbums: Collection[]; playlists: Collection[] } | null>(null);

  // Live editorial shelves from JioSaavn (charts, new albums, playlists)
  useEffect(() => {
    let alive = true;
    getHomeFeed().then(f => { if (alive) setFeed(f); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    // If we already have cached results, skip the network round-trip entirely
    if (_homeCache !== null) return;

    const delay = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
    Promise.all([
      // Quick picks — Hindi + English + global mix
      Promise.all([
        searchSongs(`new hindi songs ${YEAR}`, 4),
        searchSongs(`latest english pop hits ${YEAR}`, 4),
        searchSongs('trending punjabi songs', 4),
      ]).then(results => dedupe(results.flat())),

      // Trending now — Hindi + English + K-Pop
      Promise.all([
        getTrendingSongs(8),
        searchSongs(`trending english songs ${YEAR}`, 8),
        searchSongs(`kpop bts blackpink ${YEAR}`, 6),
        searchSongs('viral bollywood songs', 6),
      ]).then(results => dedupe(results.flat())),

      delay(250).then(() => Promise.all([
        getNewReleases(16),
      ]).then(results => dedupe(results.flat()))),

      delay(500).then(() => getArtistSongs('arijit singh', 8)),

      // Made for you — Hindi + English + global
      delay(750).then(() => Promise.all([
        searchSongs('chill hindi lofi', 10),
        searchSongs('romantic hindi songs', 10),
        searchSongs('english chill pop songs', 10),
        searchSongs('upbeat bollywood', 8),
      ]).then(results => dedupe(results.flat()))),

      delay(900).then(() => getRecommendations(12)),
    ]).then(([quickPicksRaw, trendingRaw, releasesRaw, arijitRaw, madeForYouRaw, forYouRaw]) => {
      const used = new Set<string>();

      // Quick picks - fresh diverse songs
      const picks = dedupe(quickPicksRaw).slice(0, 6);
      picks.forEach(s => used.add(s.id));

      // Trending - diverse trending songs
      const trendingF = dedupe(trendingRaw).filter(s => !used.has(s.id)).slice(0, 20);
      trendingF.forEach(s => used.add(s.id));

      const releasesF = dedupe(releasesRaw).filter(s => !used.has(s.id)).slice(0, 12);
      releasesF.forEach(s => used.add(s.id));

      // Made for you - large collection for continuous play (45 songs)
      const mfy = dedupe(madeForYouRaw).filter(s => !used.has(s.id)).slice(0, 45);
      mfy.forEach(s => used.add(s.id));

      const spot = arijitRaw.find(s => !used.has(s.id)) ?? arijitRaw[0] ?? trendingRaw[0] ?? null;

      const forYouF = dedupe(forYouRaw).filter(s => !used.has(s.id)).slice(0, 12);

      // Persist results in module cache
      _homeCache = { quickPicks: picks, trending: trendingF, releases: releasesF, madeForYou: mfy, spotlight: spot, forYou: forYouF };

      setQuickPicks(picks);
      setTrending(trendingF);
      setReleases(releasesF);
      setMadeForYou(mfy);
      setSpotlight(spot);
      setForYou(forYouF);
      setLoading(false);

      // Then quietly swap compilation copies ("World Music 2026"…) for the
      // songs' original releases so every card shows the song's own artwork.
      // Quick picks first (most visible); the rest once the page has settled,
      // and only for a handful of songs, to keep requests low on phones.
      resolveOriginals(picks, 6).then(p => {
        setQuickPicks(p);
        if (_homeCache) _homeCache = { ..._homeCache, quickPicks: p };
      }).catch(() => {});
      setTimeout(() => {
        Promise.all([resolveOriginals(trendingF, 6), resolveOriginals(releasesF, 6), resolveOriginals(mfy, 8)])
          .then(([t, r, m]) => {
            const mix = uniqueArt(m);
            setTrending(t); setReleases(uniqueArt(r)); setMadeForYou(mix);
            if (_homeCache) _homeCache = { ..._homeCache, trending: t, releases: uniqueArt(r), madeForYou: mix };
          }).catch(() => {});
      }, 2500);
    }).catch((err) => {
      console.error('HomeView fetch error:', err);
      setLoading(false);
    });
  }, []);

  // Derive recently-played songs directly from play history — no separate state needed.
  const recentSongs: Song[] = useMemo(() => historyPlays.map((it) => ({
    id: it.songId,
    title: it.title,
    artist: it.artist,
    album: '',
    year: 0,
    duration: 0,
    hue: it.hue,
    hue2: (it.hue + 40) % 360,
    src: '',
    genre: '',
    imageUrl: it.imageUrl,
  })), [historyPlays]);

  const play = useCallback((s: Song, list: Song[]) => {
    if (current?.id === s.id) { togglePlay(); return; }
    // Songs from recently-played history have no src — fetch fresh details first
    if (!s.src) {
      getSongDetails(s.id)
        .then(fresh => {
          if (fresh?.src) {
            playSongs([fresh], fresh.id);
          } else {
            // Fallback: search by title + artist and play first result
            return searchSongs(`${s.title} ${s.artist}`, 5).then(results => {
              const match = results[0];
              if (match) playSongs(results, match.id);
            });
          }
        })
        .catch(() => {});
      return;
    }
    playSongs(list, s.id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, togglePlay, playSongs]);

  const [moodLoading, setMoodLoading] = useState<string | null>(null);
  const playMood = useCallback(async (mood: typeof MOODS[0]) => {
    setMoodLoading(mood.label);
    const list = uniqueArt(dedupeSongs(await searchSongs(mood.query, 25)));
    setMoodLoading(null);
    if (list.length) playSongs(list, list[0].id);
  }, [playSongs]);

  return (
    <div className="animate-fade-in space-y-8 px-3 pb-12 sm:space-y-10 sm:px-5 lg:px-8">

      {/* ── Greeting ── */}
      <header className="pt-1">
        <p className="text-sm font-medium text-brand-400">{greeting()}{firstName ? `, ${firstName}` : ''}</p>
        <h1 className="mt-0.5 font-display text-2xl font-bold tracking-tight text-ink-50 sm:text-3xl">
          What's the vibe today?
        </h1>
      </header>

      {/* ── Quick picks ── */}
      <section>
        <h2 className="mb-3 font-display text-lg font-bold text-ink-50 sm:mb-4 sm:text-xl">Quick picks</h2>
        <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-3">
          {loading
            ? Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-14 animate-pulse rounded-lg bg-white/[0.04] sm:h-16 sm:rounded-xl" />
              ))
            : quickPicks.map(s => {
                const isCurrent = current?.id === s.id;
                const isThisPlaying = isCurrent && isPlaying;
                return (
                  <button key={s.id} onClick={() => play(s, quickPicks)}
                    className="group relative flex items-center gap-2.5 overflow-hidden rounded-lg border border-white/5
                      bg-white/[0.05] pr-2 text-left backdrop-blur-xl transition-all hover:bg-white/[0.08] active:scale-[0.98] sm:gap-3 sm:rounded-xl sm:pr-3">
                    <div className="relative h-14 w-14 shrink-0 sm:h-16 sm:w-16">
                      <Artwork title={s.title} hue={s.hue} hue2={s.hue2} imageUrl={s.imageUrl}
                        className="h-full w-full" rounded="rounded-none" />
                      {isThisPlaying && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                          <div className="flex items-end gap-[2px] h-4">
                            {[0.6, 1, 0.4].map((h, j) => (
                              <span key={j} className="w-[2px] rounded-full bg-brand-400 animate-bar-rise"
                                style={{ height: `${h * 100}%`, animationDelay: `${j * 0.2}s` }} />
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1 py-1.5">
                      <p className={`line-clamp-2 text-[13px] font-semibold leading-tight sm:text-sm ${isCurrent ? 'text-brand-400' : 'text-ink-50'}`}>{s.title}</p>
                      <p className="mt-0.5 hidden truncate text-xs text-ink-300 sm:block">{s.artist}</p>
                    </div>
                    <span className="absolute hidden sm:grid right-3 top-1/2 -translate-y-1/2 h-9 w-9 translate-x-8 place-items-center rounded-full
                      bg-brand-400 text-ink-950 opacity-0 shadow-glow transition-all duration-300
                      group-hover:translate-x-0 group-hover:opacity-100">
                      <Play size={14} className="fill-ink-950 translate-x-[1px]" />
                    </span>
                  </button>
                );
              })}
        </div>
      </section>

      {/* ── Recently played — SQUARE CARDS ── */}
      <section>
        <div className="mb-3 flex items-center gap-2 sm:mb-4">
          <Clock size={16} className="text-ink-400" />
          <h2 className="font-display text-lg font-bold text-ink-50 sm:text-xl">Recently played</h2>
        </div>
        {recentSongs.length === 0 ? (
          <p className="text-sm text-ink-400">Nothing yet — play a song and it'll show up here.</p>
        ) : (
          <div className="no-scrollbar snap-rail flex gap-3 overflow-x-auto pb-2 sm:gap-4">
            {recentSongs.map(s => {
              const isCurrent = current?.id === s.id;
              const isThisPlaying = isCurrent && isPlaying;
              return (
                <button
                  key={s.id}
                  onClick={() => play(s, recentSongs)}
                  className="snap-card group w-32 shrink-0 text-left sm:w-36 lg:w-40"
                >
                  {/* Square artwork */}
                  <div className="relative aspect-square w-full overflow-hidden rounded-2xl">
                    <Artwork title={s.title} hue={s.hue} hue2={s.hue2} imageUrl={s.imageUrl}
                      className="h-full w-full transition-transform duration-300 group-hover:scale-105"
                      rounded="rounded-2xl" hiRes />
                    {/* play overlay */}
                    <div className={`absolute inset-0 flex items-center justify-center rounded-2xl transition-all duration-200
                      ${isThisPlaying ? 'bg-black/40' : 'bg-black/0 group-hover:bg-black/35'}`}>
                      {isThisPlaying
                        ? (
                          <div className="flex items-end gap-[3px] h-5">
                            {[0.6, 1, 0.4, 0.8].map((h, j) => (
                              <span key={j} className="w-[2.5px] rounded-full bg-brand-400 animate-bar-rise"
                                style={{ height: `${h * 100}%`, animationDelay: `${j * 0.15}s` }} />
                            ))}
                          </div>
                        ) : (
                          <span className="grid h-10 w-10 place-items-center rounded-full bg-white/90 text-ink-950
                            opacity-0 shadow-lg transition-all duration-200 group-hover:opacity-100 scale-75 group-hover:scale-100">
                            <Play size={16} className="fill-ink-950 translate-x-[1px]" />
                          </span>
                        )}
                    </div>
                  </div>
                  {/* text below */}
                  <div className="mt-2.5 px-0.5">
                    <p className={`line-clamp-2 text-xs font-semibold leading-snug sm:text-sm ${isCurrent ? 'text-brand-400' : 'text-ink-50'}`}>
                      {s.title}
                    </p>
                    <p className="truncate text-[10px] text-ink-300 mt-0.5 sm:text-xs">{s.artist}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* ── For You — personalized recommendations ── */}
      {!loading && forYou.length > 0 && (
        <section>
          <div className="mb-3 flex items-center gap-2 sm:mb-4">
            <Wand2 size={16} className="text-brand-400" />
            <h2 className="font-display text-lg font-bold text-ink-50 sm:text-xl">For you</h2>
          </div>
          <div className="no-scrollbar -mx-3 grid snap-x snap-mandatory scroll-px-3 sm:scroll-px-5 lg:scroll-px-8 auto-cols-[86%] grid-flow-col grid-rows-4 gap-x-3 gap-y-1 overflow-x-auto px-3 pb-2 sm:-mx-5 sm:auto-cols-[46%] sm:px-5 lg:-mx-8 lg:auto-cols-[31%] lg:px-8">
            {forYou.map((s) => (
              <div key={s.id} className="flex snap-start items-center gap-2">
                <div className="min-w-0 flex-1">
                  <SongRowCard song={s} onPlay={() => play(s, forYou)}
                    isCurrent={current?.id === s.id} isPlaying={isPlaying && current?.id === s.id} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── Trending now ── */}
      <section>
        <div className="mb-3 flex items-center gap-2 sm:mb-4">
          <Flame size={16} className="text-ink-400" />
          <h2 className="font-display text-lg font-bold text-ink-50 sm:text-xl">Trending now</h2>
          <span className="ml-auto text-xs text-ink-400">Top {trending.length}</span>
        </div>
        {loading ? (
          <div className="space-y-1">{Array.from({ length: 4 }).map((_, i) => <SkeletonRow key={i} />)}</div>
        ) : (
          <div className="no-scrollbar -mx-3 grid snap-x snap-mandatory scroll-px-3 sm:scroll-px-5 lg:scroll-px-8 auto-cols-[86%] grid-flow-col grid-rows-4 gap-x-3 gap-y-1 overflow-x-auto px-3 pb-2 sm:-mx-5 sm:auto-cols-[46%] sm:px-5 lg:-mx-8 lg:auto-cols-[31%] lg:px-8">
              {trending.map((s, i) => (
                <div key={s.id} className="flex snap-start items-center gap-2">
                    <span className="w-5 shrink-0 text-center font-display text-base font-bold tabular-nums text-ink-400">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <SongRowCard song={s} onPlay={() => play(s, trending)}
                      isCurrent={current?.id === s.id} isPlaying={isPlaying && current?.id === s.id} />
                  </div>
                </div>
              ))}
            </div>
        )}
      </section>

      {/* ── Charts / new albums / playlists (open full A–Z collections) ── */}
      {feed && (
        <>
          <CollectionShelf title="Top charts" items={feed.charts} />
          <CollectionShelf title="New albums" items={feed.newAlbums} />
          <CollectionShelf title="Popular playlists" items={feed.playlists} />
        </>
      )}

      {/* ── New releases ── */}
      <section>
        <div className="mb-3 flex items-center gap-2 sm:mb-4">
          <h2 className="font-display text-lg font-bold text-ink-50 sm:text-xl">New releases</h2>
          <span className="rounded-full bg-brand-400/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand-300">Fresh</span>
        </div>
        <div className="no-scrollbar snap-rail flex gap-3 overflow-x-auto pb-2 sm:gap-4">
          {loading
            ? Array.from({ length: 6 }).map((_, i) => <SkeletonAlbum key={i} />)
            : releases.map(s => {
                const isCurrent = current?.id === s.id;
                const isThisPlaying = isCurrent && isPlaying;
                return (
                  <button key={s.id} onClick={() => play(s, releases)}
                    className="snap-card group w-36 shrink-0 text-left sm:w-40 lg:w-44">
                    <div className="relative aspect-square w-full overflow-hidden rounded-2xl shadow-card">
                      <Artwork title={s.title} hue={s.hue} hue2={s.hue2} imageUrl={s.imageUrl}
                        className="h-full w-full transition-transform duration-300 group-hover:scale-105" rounded="rounded-2xl" hiRes />
                      <span className={`absolute bottom-2 right-2 grid h-10 w-10 place-items-center rounded-full bg-brand-400 text-ink-950 shadow-glow transition-all duration-300
                        ${isThisPlaying ? 'opacity-100' : 'translate-y-2 opacity-0 group-hover:translate-y-0 group-hover:opacity-100'}`}>
                        {isThisPlaying ? <Pause size={15} className="fill-ink-950" /> : <Play size={15} className="translate-x-[1px] fill-ink-950" />}
                      </span>
                    </div>
                    <p className={`mt-2.5 truncate text-sm font-semibold ${isCurrent ? 'text-brand-400' : 'text-ink-50'}`}>{s.title}</p>
                    <p className="mt-0.5 truncate text-xs text-ink-400">{s.artist}</p>
                  </button>
                );
              })}
        </div>
      </section>

      {/* ── Made For You — mood based playlists ── */}
      <section>
        <div className="mb-3 flex items-center gap-2 sm:mb-4">
          <Sparkles size={16} className="text-ink-400" />
          <h2 className="font-display text-lg font-bold text-ink-50 sm:text-xl">Made for you</h2>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-6">
          {MOODS.map(mood => {
            const busy = moodLoading === mood.label;
            return (
              <button
                key={mood.label}
                onClick={() => playMood(mood)}
                disabled={busy}
                className="group relative flex h-32 flex-col overflow-hidden rounded-2xl p-3.5 text-left shadow-card transition-transform duration-200 hover:scale-[1.02] active:scale-[0.98] sm:h-36 sm:p-4"
                style={{ background: `linear-gradient(140deg, hsl(${mood.hue} 62% 38%), hsl(${mood.hue2} 58% 17%))` }}
              >
                <span aria-hidden className="pointer-events-none absolute -bottom-3 -right-1 rotate-12 select-none text-[3.6rem] leading-none transition-transform duration-300 group-hover:rotate-0 group-hover:scale-110 sm:text-7xl">
                  {mood.icon}
                </span>
                <span className="relative block font-display text-[15px] font-bold leading-tight text-white sm:text-lg">{mood.label}</span>
                <span className="relative mt-0.5 block text-[11px] font-medium text-white/75 sm:text-xs">{mood.sub}</span>
                <span className="relative mt-auto grid h-8 w-8 place-items-center rounded-full bg-white/95 text-ink-950 shadow-lg sm:h-9 sm:w-9">
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <Play size={14} className="translate-x-[1px] fill-ink-950" />}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* ── Made for you songs rail ── */}
      {!loading && madeForYou.length > 0 && (
        <section>
          <div className="mb-3 flex items-baseline justify-between sm:mb-4">
            <h2 className="font-display text-lg font-bold text-ink-50 sm:text-xl">Your daily mix</h2>
            <button onClick={() => playSongs(madeForYou, madeForYou[0].id)} className="text-xs font-semibold text-brand-300 hover:text-brand-200">Play all</button>
          </div>
          <div className="no-scrollbar snap-rail flex gap-3 overflow-x-auto pb-2 sm:gap-4">
            {madeForYou.map(s => (
              <div key={s.id} className="snap-card w-32 shrink-0 sm:w-36 lg:w-40">
                <button
                  onClick={() => play(s, madeForYou)}
                  className="group w-full text-left"
                >
                  <div className="relative aspect-square w-full overflow-hidden rounded-2xl">
                    <Artwork title={s.title} hue={s.hue} hue2={s.hue2} imageUrl={s.imageUrl}
                      className="h-full w-full transition-transform duration-300 group-hover:scale-105"
                      rounded="rounded-2xl" hiRes />
                    <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-black/0 group-hover:bg-black/35 transition-all duration-200">
                      <span className="grid h-10 w-10 place-items-center rounded-full bg-white/90 text-ink-950
                        opacity-0 shadow-lg transition-all duration-200 group-hover:opacity-100 scale-75 group-hover:scale-100">
                        <Play size={16} className="fill-ink-950 translate-x-[1px]" />
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 px-0.5">
                    <p className={`line-clamp-2 text-xs font-semibold leading-snug sm:text-sm ${current?.id === s.id ? 'text-brand-400' : 'text-ink-50'}`}>
                      {s.title}
                    </p>
                    <p className="truncate text-[10px] text-ink-300 mt-0.5 sm:text-xs">{s.artist}</p>
                  </div>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── Artist spotlight ── */}
      {!loading && spotlight && (
        <section
          className="relative overflow-hidden rounded-2xl border border-white/5 p-5 sm:rounded-3xl sm:p-6 lg:p-8"
          style={{ background: `linear-gradient(135deg, hsl(${spotlight.hue} 55% 20%), hsl(${spotlight.hue2} 45% 12%))` }}
        >
          <div className="pointer-events-none absolute inset-0 opacity-20 mix-blend-overlay"
            style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, #fff 1px, transparent 0)', backgroundSize: '4px 4px' }} />
          <div className="relative flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-6">
            <Artwork title={spotlight.title} hue={spotlight.hue} hue2={spotlight.hue2} imageUrl={spotlight.imageUrl}
              className="h-24 w-24 shrink-0 shadow-2xl sm:h-28 sm:w-28 lg:h-32 lg:w-32" rounded="rounded-2xl" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-brand-400">Artist spotlight</p>
              <h2 className="mt-1 font-display text-xl font-bold text-ink-50 sm:text-2xl lg:text-3xl">{spotlight.artist}</h2>
              <p className="mt-1 max-w-md text-xs text-ink-200 sm:text-sm line-clamp-2">
                "{spotlight.title}" — from {spotlight.album} ({spotlight.year})
              </p>
              <button
                onClick={() => play(spotlight, [spotlight, ...trending])}
                className="mt-3 flex items-center gap-2 rounded-full bg-brand-400 px-4 py-2 text-sm font-semibold
                  text-ink-950 shadow-glow transition-transform hover:scale-105 active:scale-95 sm:mt-4 sm:px-5 sm:py-2.5"
              >
                <Play size={16} className="fill-ink-950 translate-x-[1px]" /> Play
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
});
import { memo, useCallback, useEffect, useState } from 'react';
import { Heart, Loader2, Music2, Pause, Play, Shuffle } from 'lucide-react';
import { getCollection, type CollectionDetails, type CollectionKind } from '../saavn';
import { usePlayer } from '../player';
import { useLikes } from '../likes';
import { Artwork } from '../components/Artwork';
import { CollectionShelf } from '../components/CollectionCard';
import { SongMoreButton } from '../components/SongMenu';
import { formatTime, imgSize, shuffleArray } from '../lib';
import type { Song } from '../types';

const LABEL: Record<CollectionKind, string> = { album: 'Album', playlist: 'Playlist', artist: 'Artist' };

/** Album, playlist or artist page backed by the live JioSaavn catalog. */
export const CollectionView = memo(function CollectionView({ kind, id, title }: { kind: CollectionKind; id: string; title?: string }) {
  const { playSongs, current, isPlaying, togglePlay } = usePlayer();
  const { isLiked, toggle } = useLikes();
  const [data, setData] = useState<CollectionDetails | null>(null);
  const [songs, setSongs] = useState<Song[]>([]);
  const [page, setPage] = useState(kind === 'artist' ? 0 : 1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setFailed(false); setData(null); setSongs([]); setDone(false);
    setPage(kind === 'artist' ? 0 : 1);
    getCollection(kind, id).then(d => {
      if (cancelled) return;
      if (!d) { setFailed(true); setLoading(false); return; }
      setData(d);
      setSongs(d.songs);
      // Albums come complete; playlists/artists may have more pages
      setDone(kind === 'album' || (kind === 'playlist' && (d.lastPage ?? true)));
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [kind, id]);

  const loadMore = useCallback(async () => {
    if (loadingMore || done) return;
    setLoadingMore(true);
    const next = page + 1;
    const d = await getCollection(kind, id, next);
    setLoadingMore(false);
    if (!d || !d.songs.length) { setDone(true); return; }
    setPage(next);
    setSongs(prev => {
      const seen = new Set(prev.map(s => s.id));
      return [...prev, ...d.songs.filter(s => !seen.has(s.id))];
    });
    if (d.lastPage) setDone(true);
  }, [loadingMore, done, page, kind, id]);

  const activeHere = !!current && songs.some(s => s.id === current.id);
  const playingHere = activeHere && isPlaying;

  const playAll = () => {
    if (activeHere) { togglePlay(); return; }
    if (songs.length) playSongs(songs, songs[0].id);
  };
  const shufflePlay = () => {
    if (!songs.length) return;
    const list = shuffleArray(songs);
    playSongs(list, list[0].id);
  };
  const playRow = (s: Song) => {
    if (current?.id === s.id) togglePlay();
    else playSongs(songs, s.id);
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-32 text-ink-400">
        <Loader2 size={28} className="animate-spin text-brand-400" />
        <p className="mt-3 text-sm">Loading {title ?? LABEL[kind].toLowerCase()}…</p>
      </div>
    );
  }

  if (failed || !data) {
    return (
      <div className="flex flex-col items-center justify-center py-32 text-center">
        <Music2 size={28} className="text-ink-500" />
        <p className="mt-3 font-display text-lg text-ink-100">Couldn't load this {LABEL[kind].toLowerCase()}</p>
        <p className="mt-1 text-sm text-ink-400">Check your connection and try again.</p>
      </div>
    );
  }

  const totalSec = songs.reduce((a, s) => a + (s.duration || 0), 0);
  const round = kind === 'artist' ? 'rounded-full' : 'rounded-2xl';

  return (
    <div className="animate-fade-in pb-12">
      {/* Hero */}
      <div className="relative overflow-hidden px-4 pb-6 pt-8 lg:px-8">
        {data.imageUrl && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 scale-125 opacity-40 blur-3xl"
            style={{ backgroundImage: `url(${imgSize(data.imageUrl, 50)})`, backgroundSize: 'cover', backgroundPosition: 'center' }}
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-transparent to-ink-950" />
        <div className="relative flex flex-col items-center gap-6 md:flex-row md:items-end">
          <div className={`h-44 w-44 shrink-0 overflow-hidden ${round} bg-ink-800 shadow-2xl md:h-52 md:w-52`}>
            {data.imageUrl
              ? <img src={data.imageUrl} alt="" className="h-full w-full object-cover" />
              : <div className="grid h-full w-full place-items-center text-ink-500"><Music2 size={40} /></div>}
          </div>
          <div className="min-w-0 flex-1 text-center md:text-left">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-200">{LABEL[kind]}</p>
            <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-white text-balance lg:text-5xl">{data.name}</h1>
            {data.subtitle && <p className="mt-3 line-clamp-2 text-sm text-ink-200">{data.subtitle}</p>}
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-sm text-ink-300 md:justify-start">
              {data.year && <><span>{data.year}</span><span>·</span></>}
              <span>{data.total && data.total > songs.length ? `${data.total.toLocaleString()} songs` : `${songs.length} songs`}</span>
              {totalSec > 0 && <><span>·</span><span className="tabular-nums">{Math.round(totalSec / 60)} min</span></>}
            </div>
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-4 px-4 py-4 lg:px-8">
        <button
          onClick={playAll}
          disabled={!songs.length}
          aria-label={playingHere ? 'Pause' : 'Play all'}
          className="grid h-14 w-14 place-items-center rounded-full bg-brand-400 text-ink-950 shadow-glow transition-transform hover:scale-105 active:scale-95 disabled:opacity-50"
        >
          {playingHere ? <Pause size={24} className="fill-ink-950" /> : <Play size={24} className="translate-x-[1px] fill-ink-950" />}
        </button>
        <button
          onClick={shufflePlay}
          disabled={!songs.length}
          aria-label="Shuffle play"
          className="rounded-full p-2 text-ink-200 transition-colors hover:text-ink-50 disabled:opacity-50"
        >
          <Shuffle size={22} />
        </button>
      </div>

      {/* Songs */}
      <div className="px-2 lg:px-6">
        {songs.map((s, i) => {
          const isCurrent = current?.id === s.id;
          const liked = isLiked(s.id);
          return (
            <div
              key={s.id}
              onClick={() => playRow(s)}
              className="group grid cursor-pointer grid-cols-[24px_44px_1fr_auto] items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-white/5"
            >
              <span className="text-center text-sm tabular-nums text-ink-300">
                {isCurrent && isPlaying ? (
                  <span className="flex h-4 items-end justify-center gap-[2px]">
                    {[0.6, 1, 0.4].map((h, j) => (
                      <span key={j} className="w-[2px] animate-bar-rise rounded-full bg-brand-400" style={{ height: `${h * 100}%`, animationDelay: `${j * 0.2}s` }} />
                    ))}
                  </span>
                ) : i + 1}
              </span>
              <Artwork title={s.title} hue={s.hue} hue2={s.hue2} imageUrl={s.imageUrl} className="h-10 w-10" rounded="rounded-md" />
              <div className="min-w-0">
                <p className={`line-clamp-1 text-sm font-medium ${isCurrent ? 'text-brand-400' : 'text-ink-50'}`}>{s.title}</p>
                <p className="mt-0.5 line-clamp-1 text-xs text-ink-300">{s.artist}{kind !== 'album' && s.album ? ` · ${s.album}` : ''}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={(e) => { e.stopPropagation(); toggle(s); }}
                  aria-label={liked ? 'Unlike' : 'Like'}
                  className={`rounded-full p-1.5 transition-colors ${liked ? 'text-accent-400' : 'text-ink-400 hover:text-ink-50'}`}
                >
                  <Heart size={16} className={liked ? 'fill-accent-400' : ''} />
                </button>
                <span className="hidden w-10 text-right text-xs tabular-nums text-ink-300 sm:inline">{formatTime(s.duration)}</span>
                <SongMoreButton song={s} />
              </div>
            </div>
          );
        })}

        {!done && songs.length > 0 && (
          <div className="flex justify-center py-6">
            <button
              onClick={loadMore}
              disabled={loadingMore}
              className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-5 py-2.5 text-sm font-semibold text-ink-100 transition hover:bg-white/[0.08] disabled:opacity-60"
            >
              {loadingMore && <Loader2 size={15} className="animate-spin" />}
              {loadingMore ? 'Loading…' : 'Load more songs'}
            </button>
          </div>
        )}
      </div>

      {kind === 'artist' && !!data.albums?.length && (
        <div className="mt-6 px-3 sm:px-5 lg:px-8">
          <CollectionShelf title="Albums & singles" items={data.albums} />
        </div>
      )}
    </div>
  );
});

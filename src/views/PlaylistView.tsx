import { memo, useCallback, useEffect, useState } from 'react';
import { Check, Edit3, Loader2, Music2, Pause, Play, Search, Shuffle, Trash2, X } from 'lucide-react';
import { usePlayer } from '../player';
import { useNav } from '../nav';
import { Artwork } from '../components/Artwork';
import { PlaylistCover, SongMoreButton } from '../components/SongMenu';
import { deletePlaylist, fetchPlaylist, removeFromPlaylist, renamePlaylist, usePlaylists, type UserPlaylist } from '../playlists';
import { formatTime, imgSize, shuffleArray } from '../lib';
import { toast } from '../toast';
import type { Song } from '../types';

/** A user's own playlist (stored on the server). */
export const PlaylistView = memo(function PlaylistView({ id }: { id: string }) {
  const { playSongs, current, isPlaying, togglePlay } = usePlayer();
  const { navigate, back } = useNav();
  const { playlists } = usePlaylists();
  const [info, setInfo] = useState<UserPlaylist | null>(null);
  const [songs, setSongs] = useState<Song[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    const r = await fetchPlaylist(id);
    if (r) { setInfo(r.playlist); setSongs(r.songs); setName(r.playlist.name); }
    setLoading(false);
  }, [id]);

  // Reload when this playlist changes elsewhere (e.g. a song added from the ⋯ menu)
  const listEntry = playlists.find(p => p.id === id);
  useEffect(() => { load(); }, [load, listEntry?.count, listEntry?.updated_at]);

  if (loading) {
    return <div className="flex justify-center py-32"><Loader2 size={28} className="animate-spin text-brand-400" /></div>;
  }
  if (!info) {
    return (
      <div className="flex flex-col items-center justify-center py-32 text-center">
        <Music2 size={28} className="text-ink-500" />
        <p className="mt-3 font-display text-lg text-ink-100">Playlist not found</p>
        <button onClick={() => navigate({ name: 'library' })} className="mt-4 rounded-full bg-white/10 px-4 py-2 text-sm text-ink-50">Go to Library</button>
      </div>
    );
  }

  const covers = songs.map(s => s.imageUrl ?? '').filter(Boolean);
  const totalMin = Math.round(songs.reduce((t, s) => t + (s.duration || 0), 0) / 60);
  const activeHere = !!current && songs.some(s => s.id === current.id);

  const playAll = () => {
    if (activeHere) { togglePlay(); return; }
    if (songs.length) playSongs(songs, songs[0].id);
  };
  const shufflePlay = () => {
    if (!songs.length) return;
    const list = shuffleArray(songs);
    playSongs(list, list[0].id);
  };
  const saveName = async () => {
    const n = name.trim();
    if (n && n !== info.name) { await renamePlaylist(id, n); setInfo({ ...info, name: n }); }
    setEditing(false);
  };
  const remove = async (song: Song) => {
    setSongs(list => list.filter(s => s.id !== song.id));
    await removeFromPlaylist(id, song.id);
    toast(`Removed from ${info.name}`);
  };
  const destroy = async () => {
    await deletePlaylist(id);
    toast(`Deleted "${info.name}"`);
    back();
  };

  return (
    <div className="animate-fade-in pb-12">
      {/* Hero */}
      <div className="relative overflow-hidden px-4 pb-6 pt-6 lg:px-8">
        {covers[0] && (
          <img src={imgSize(covers[0], 50)} alt="" aria-hidden className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-35 blur-3xl" />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-transparent to-ink-950" />
        <div className="relative flex flex-col items-center gap-5 md:flex-row md:items-end">
          <PlaylistCover covers={covers} className="h-44 w-44 shrink-0 rounded-2xl shadow-2xl md:h-52 md:w-52" />
          <div className="w-full min-w-0 flex-1 text-center md:text-left">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-200">Your playlist</p>
            {editing ? (
              <form onSubmit={(e) => { e.preventDefault(); saveName(); }} className="mt-2 flex items-center justify-center gap-2 md:justify-start">
                <input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)}
                  className="w-full max-w-md rounded-xl border border-white/15 bg-white/[0.07] px-3 py-2 font-display text-2xl font-bold text-white outline-none focus:border-brand-400/60" />
                <button type="submit" aria-label="Save" className="grid h-10 w-10 place-items-center rounded-xl bg-brand-400 text-ink-950"><Check size={18} /></button>
                <button type="button" aria-label="Cancel" onClick={() => { setEditing(false); setName(info.name); }} className="grid h-10 w-10 place-items-center rounded-xl bg-white/10 text-white"><X size={18} /></button>
              </form>
            ) : (
              <button onClick={() => setEditing(true)} className="group mt-2 inline-flex max-w-full items-center gap-2">
                <h1 className="truncate font-display text-3xl font-bold tracking-tight text-white lg:text-5xl">{info.name}</h1>
                <Edit3 size={16} className="shrink-0 text-white/40 group-hover:text-white" />
              </button>
            )}
            <p className="mt-2 text-sm text-ink-300">{songs.length} song{songs.length === 1 ? '' : 's'}{totalMin ? ` · ${totalMin} min` : ''}</p>
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-3 px-4 py-4 lg:px-8">
        <button onClick={playAll} disabled={!songs.length} aria-label={activeHere && isPlaying ? 'Pause' : 'Play'}
          className="grid h-14 w-14 place-items-center rounded-full bg-brand-400 text-ink-950 shadow-glow transition-transform hover:scale-105 active:scale-95 disabled:opacity-40">
          {activeHere && isPlaying ? <Pause size={24} className="fill-ink-950" /> : <Play size={24} className="translate-x-[1px] fill-ink-950" />}
        </button>
        <button onClick={shufflePlay} disabled={!songs.length}
          className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-4 py-2.5 text-sm font-semibold text-ink-100 transition hover:bg-white/[0.1] disabled:opacity-40">
          <Shuffle size={15} /> Shuffle
        </button>
        <button onClick={() => setConfirmDelete(true)} aria-label="Delete playlist"
          className="ml-auto grid h-10 w-10 place-items-center rounded-full text-ink-300 transition hover:bg-red-500/10 hover:text-red-400">
          <Trash2 size={18} />
        </button>
      </div>

      {confirmDelete && (
        <div className="mx-4 mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 lg:mx-8">
          <p className="flex-1 text-sm text-red-200">Delete "{info.name}"? This can't be undone.</p>
          <button onClick={destroy} className="rounded-full bg-red-500 px-4 py-1.5 text-sm font-semibold text-white">Delete</button>
          <button onClick={() => setConfirmDelete(false)} className="rounded-full bg-white/10 px-4 py-1.5 text-sm font-semibold text-white">Cancel</button>
        </div>
      )}

      {/* Songs */}
      <div className="px-2 lg:px-6">
        {songs.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <div className="grid h-16 w-16 place-items-center rounded-2xl border border-white/5 bg-white/[0.03] text-ink-500"><Music2 size={28} /></div>
            <p className="text-sm font-medium text-ink-200">This playlist is empty</p>
            <p className="max-w-xs text-xs text-ink-400">Find a song, tap <b>⋯</b> and choose <b>Add to playlist</b>.</p>
            <button onClick={() => navigate({ name: 'search' })}
              className="mt-1 flex items-center gap-2 rounded-full bg-brand-400 px-5 py-2.5 text-sm font-semibold text-ink-950 shadow-glow">
              <Search size={15} /> Find songs
            </button>
          </div>
        ) : songs.map((s, i) => {
          const isCurrent = current?.id === s.id;
          return (
            <div key={s.id}
              role="button" tabIndex={0}
              onClick={() => (isCurrent ? togglePlay() : playSongs(songs, s.id))}
              onKeyDown={(e) => { if (e.key === 'Enter') playSongs(songs, s.id); }}
              className={`group flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 transition-colors hover:bg-white/5 ${isCurrent ? 'bg-brand-500/10' : ''}`}>
              <span className={`w-5 shrink-0 text-center text-xs tabular-nums ${isCurrent ? 'text-brand-400' : 'text-ink-400'}`}>{i + 1}</span>
              <Artwork title={s.title} hue={s.hue} hue2={s.hue2} imageUrl={s.imageUrl} className="h-11 w-11 shrink-0" rounded="rounded-lg" />
              <div className="min-w-0 flex-1">
                <p className={`truncate text-sm font-medium ${isCurrent ? 'text-brand-400' : 'text-ink-50'}`}>{s.title}</p>
                <p className="truncate text-xs text-ink-400">{s.artist}</p>
              </div>
              <span className="hidden text-xs tabular-nums text-ink-400 sm:block">{formatTime(s.duration)}</span>
              <button onClick={(e) => { e.stopPropagation(); remove(s); }} aria-label={`Remove ${s.title}`}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-400 transition hover:bg-white/10 hover:text-ink-50">
                <X size={16} />
              </button>
              <SongMoreButton song={s} />
            </div>
          );
        })}
      </div>
    </div>
  );
});

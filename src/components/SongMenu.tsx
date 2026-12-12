/**
 * Song actions sheet — opened from any "⋯" button via openSongMenu(song).
 * Play next · Add to queue · Add to playlist (pick / create) · Like · Go to artist · Share
 * One <SongMenuHost /> is mounted in App inside the player + nav providers.
 */
import { memo, useEffect, useState } from 'react';
import {
  Check, ChevronLeft, ChevronRight, Heart, ListEnd, ListPlus, ListVideo, Loader2,
  MoreHorizontal, Music2, Plus, Share2, User, X,
} from 'lucide-react';
import type { Song } from '../types';
import { usePlayer } from '../player';
import { useNav } from '../nav';
import { useLikes } from '../likes';
import { openArtist } from '../openArtist';
import { addToPlaylist, createPlaylist, usePlaylists, type UserPlaylist } from '../playlists';
import { toast } from '../toast';
import { Artwork } from './Artwork';

type MenuState = { song: Song; mode: 'menu' | 'playlist' } | null;
let _state: MenuState = null;
const _subs = new Set<() => void>();

/** Open the actions sheet for a song (mode 'playlist' jumps straight to the picker). */
export function openSongMenu(song: Song, mode: 'menu' | 'playlist' = 'menu') {
  _state = { song, mode };
  _subs.forEach(fn => fn());
}

function closeSongMenu() {
  _state = null;
  _subs.forEach(fn => fn());
}

/** Small "⋯" button for song rows. Stops the click from also playing the row. */
export const SongMoreButton = memo(function SongMoreButton({ song, className = '' }: { song: Song; className?: string }) {
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); e.preventDefault(); openSongMenu(song); }}
      aria-label={`More options for ${song.title}`}
      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-300 transition-colors hover:bg-white/10 hover:text-ink-50 ${className}`}
    >
      <MoreHorizontal size={18} />
    </button>
  );
});

/** 2×2 cover mosaic for a playlist (or a music note when empty). */
export function PlaylistCover({ covers, className = '' }: { covers: string[]; className?: string }) {
  const imgs = covers.filter(Boolean);
  if (!imgs.length) {
    return (
      <div className={`grid place-items-center bg-gradient-to-br from-brand-500/40 to-accent-500/30 text-white/80 ${className}`}>
        <Music2 size={20} />
      </div>
    );
  }
  if (imgs.length < 4) return <img src={imgs[0]} alt="" className={`object-cover ${className}`} />;
  return (
    <div className={`grid grid-cols-2 grid-rows-2 overflow-hidden ${className}`}>
      {imgs.slice(0, 4).map((u, i) => <img key={i} src={u} alt="" className="h-full w-full object-cover" />)}
    </div>
  );
}

function Row({ icon: Icon, label, onClick, trailing }: {
  icon: typeof Heart; label: string; onClick: () => void; trailing?: React.ReactNode;
}) {
  return (
    <button onClick={onClick}
      className="flex w-full items-center gap-4 rounded-xl px-3 py-3 text-left text-[15px] font-medium text-white transition-colors hover:bg-white/[0.07] active:bg-white/10">
      <Icon size={20} className="shrink-0 text-white/70" />
      <span className="flex-1">{label}</span>
      {trailing}
    </button>
  );
}

function PlaylistPicker({ song, onDone, onBack }: { song: Song; onDone: () => void; onBack?: () => void }) {
  const { playlists, loading } = usePlaylists();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const pick = async (p: UserPlaylist) => {
    setBusy(p.id);
    const added = await addToPlaylist(p.id, song);
    setBusy(null);
    toast(added ? `Added to ${p.name}` : `Already in ${p.name}`);
    onDone();
  };

  const create = async () => {
    const n = name.trim() || 'My playlist';
    setBusy('new');
    const p = await createPlaylist(n, song);
    setBusy(null);
    toast(p ? `Created "${n}" with this song` : 'Could not create playlist');
    onDone();
  };

  return (
    <div>
      <div className="mb-2 flex items-center gap-2 px-1">
        {onBack && (
          <button onClick={onBack} aria-label="Back" className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-white/80 hover:bg-white/20">
            <ChevronLeft size={18} />
          </button>
        )}
        <p className="font-display text-base font-bold text-white">Add to playlist</p>
      </div>

      {creating ? (
        <form onSubmit={(e) => { e.preventDefault(); create(); }} className="mb-3 flex gap-2 px-1">
          <input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Playlist name"
            className="min-w-0 flex-1 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2.5 text-sm text-white outline-none placeholder:text-white/40 focus:border-brand-400/60" />
          <button type="submit" disabled={busy === 'new'}
            className="flex items-center gap-1.5 rounded-xl bg-brand-400 px-4 text-sm font-semibold text-ink-950 disabled:opacity-60">
            {busy === 'new' ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Create
          </button>
        </form>
      ) : (
        <button onClick={() => setCreating(true)}
          className="mb-1 flex w-full items-center gap-3.5 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-white/[0.07]">
          <span className="grid h-12 w-12 place-items-center rounded-lg bg-white/10 text-white"><Plus size={22} /></span>
          <span className="text-[15px] font-semibold text-white">New playlist</span>
        </button>
      )}

      <div className="max-h-[42vh] space-y-0.5 overflow-y-auto no-scrollbar">
        {loading && <div className="flex justify-center py-6"><Loader2 size={20} className="animate-spin text-white/50" /></div>}
        {!loading && playlists.length === 0 && !creating && (
          <p className="px-3 py-4 text-sm text-white/50">No playlists yet — create your first one above.</p>
        )}
        {playlists.map(p => (
          <button key={p.id} onClick={() => pick(p)} disabled={!!busy}
            className="flex w-full items-center gap-3.5 rounded-xl px-2 py-2 text-left transition-colors hover:bg-white/[0.07] disabled:opacity-60">
            <PlaylistCover covers={p.covers} className="h-12 w-12 shrink-0 rounded-lg" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium text-white">{p.name}</span>
              <span className="block text-xs text-white/50">{p.count} song{p.count === 1 ? '' : 's'}</span>
            </span>
            {busy === p.id && <Loader2 size={16} className="animate-spin text-white/60" />}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SongMenuHost() {
  const [state, setState] = useState<MenuState>(_state);
  const [mode, setMode] = useState<'menu' | 'playlist'>('menu');
  const { playNext, addToQueue } = usePlayer();
  const { navigate } = useNav();
  const { isLiked, toggle } = useLikes();

  useEffect(() => {
    const fn = () => { setState(_state); if (_state) setMode(_state.mode); };
    _subs.add(fn);
    return () => { _subs.delete(fn); };
  }, []);

  useEffect(() => {
    if (!state) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') closeSongMenu(); };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [state]);

  if (!state) return null;
  const { song } = state;
  const liked = isLiked(song.id);

  const share = async () => {
    const text = `${song.title} — ${song.artist}`;
    const url = window.location.origin;
    try {
      const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
      if (nav.share) await nav.share({ title: song.title, text, url });
      else { await navigator.clipboard.writeText(`${text} · ${url}`); toast('Copied song info'); }
    } catch { /* cancelled */ }
    closeSongMenu();
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label="Song options">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-fade-in" onClick={closeSongMenu} />
      <div className="relative z-10 w-full overflow-hidden rounded-t-[26px] border border-white/10 bg-ink-900/95 p-4 pb-[max(16px,env(safe-area-inset-bottom))] shadow-2xl backdrop-blur-2xl animate-sheet-up
        sm:max-w-sm sm:rounded-3xl sm:animate-sheet-in">
        <div className="mx-auto mb-3 h-[5px] w-10 rounded-full bg-white/20 sm:hidden" />

        {/* Song header */}
        <div className="mb-3 flex items-center gap-3 border-b border-white/[0.08] px-1 pb-3">
          <Artwork title={song.title} hue={song.hue} hue2={song.hue2} imageUrl={song.imageUrl} className="h-12 w-12 shrink-0" rounded="rounded-lg" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold text-white">{song.title}</p>
            <p className="truncate text-xs text-white/55">{song.artist}</p>
          </div>
          <button onClick={closeSongMenu} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-white/70 hover:bg-white/20">
            <X size={16} />
          </button>
        </div>

        {mode === 'playlist' ? (
          <PlaylistPicker song={song} onDone={closeSongMenu} onBack={state.mode === 'menu' ? () => setMode('menu') : undefined} />
        ) : (
          <div className="space-y-0.5">
            <Row icon={ListVideo} label="Play next" onClick={() => { playNext(song); toast('Playing next'); closeSongMenu(); }} />
            <Row icon={ListEnd} label="Add to queue" onClick={() => { addToQueue(song); toast('Added to queue'); closeSongMenu(); }} />
            <Row icon={ListPlus} label="Add to playlist" onClick={() => setMode('playlist')}
              trailing={<ChevronRight size={18} className="text-white/40" />} />
            <Row icon={Heart} label={liked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
              onClick={() => { toggle(song); toast(liked ? 'Removed from Liked Songs' : 'Added to Liked Songs'); closeSongMenu(); }} />
            <Row icon={User} label="Go to artist" onClick={() => { closeSongMenu(); openArtist(song.artist, navigate); }} />
            <Row icon={Share2} label="Share" onClick={share} />
          </div>
        )}
      </div>
    </div>
  );
}

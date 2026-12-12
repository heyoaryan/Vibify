import { memo, useEffect, useState } from 'react';
import { Check, ListMusic, Loader2, Plus, X } from 'lucide-react';
import { useNav } from '../nav';
import { createPlaylist, usePlaylists } from '../playlists';
import { PlaylistCover } from '../components/SongMenu';
import { CollectionShelf } from '../components/CollectionCard';
import { getHomeFeed, type Collection } from '../saavn';

/** "Playlists" tab — the user's own playlists, plus popular ones to discover. */
export const PlaylistsView = memo(function PlaylistsView() {
  const { navigate } = useNav();
  const { playlists, loading } = usePlaylists();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [discover, setDiscover] = useState<{ playlists: Collection[]; charts: Collection[] } | null>(null);

  useEffect(() => {
    let alive = true;
    getHomeFeed().then(f => { if (alive) setDiscover({ playlists: f.playlists, charts: f.charts }); });
    return () => { alive = false; };
  }, []);

  const create = async () => {
    setSaving(true);
    const p = await createPlaylist(name.trim() || 'My playlist');
    setSaving(false);
    setCreating(false);
    setName('');
    if (p) navigate({ name: 'playlist', id: p.id });
  };

  return (
    <div className="animate-fade-in space-y-8 px-3 pb-12 sm:px-5 lg:px-8">
      {/* Header */}
      <header className="flex items-end justify-between gap-3 pt-1">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-50 sm:text-3xl">Your playlists</h1>
          <p className="mt-0.5 text-sm text-ink-400">
            {loading ? 'Loading…' : playlists.length ? `${playlists.length} playlist${playlists.length === 1 ? '' : 's'}` : 'Make your first one'}
          </p>
        </div>
        {!creating && (
          <button onClick={() => setCreating(true)}
            className="flex shrink-0 items-center gap-1.5 rounded-full bg-brand-400 px-4 py-2 text-sm font-semibold text-ink-950 shadow-glow transition hover:scale-105 active:scale-95">
            <Plus size={16} /> New playlist
          </button>
        )}
      </header>

      {creating && (
        <form onSubmit={(e) => { e.preventDefault(); create(); }} className="flex gap-2">
          <input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Give it a name — e.g. Road Trip"
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/[0.05] px-4 py-3 text-sm text-ink-50 outline-none placeholder:text-ink-400 focus:border-brand-400/50" />
          <button type="submit" disabled={saving} className="flex items-center gap-1.5 rounded-xl bg-brand-400 px-5 text-sm font-semibold text-ink-950 disabled:opacity-60">
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Create
          </button>
          <button type="button" aria-label="Cancel" onClick={() => setCreating(false)} className="grid w-11 place-items-center rounded-xl bg-white/[0.07] text-ink-200">
            <X size={16} />
          </button>
        </form>
      )}

      {/* Your playlists grid */}
      {loading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i}><div className="aspect-square animate-pulse rounded-2xl bg-white/[0.05]" /><div className="mt-2 h-3 w-2/3 animate-pulse rounded bg-white/[0.05]" /></div>
          ))}
        </div>
      ) : playlists.length === 0 ? (
        <button onClick={() => setCreating(true)}
          className="flex w-full flex-col items-center gap-3 rounded-3xl border border-dashed border-white/15 bg-white/[0.02] px-6 py-12 text-center transition hover:border-brand-400/40">
          <div className="grid h-16 w-16 place-items-center rounded-2xl bg-brand-500/15 text-brand-300"><ListMusic size={28} /></div>
          <p className="font-display text-lg font-bold text-ink-50">Create your first playlist</p>
          <p className="max-w-sm text-sm text-ink-400">Make one here, or tap <b>⋯</b> on any song and choose <b>Add to playlist</b>.</p>
        </button>
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 lg:grid-cols-5">
          {playlists.map(p => (
            <button key={p.id} onClick={() => navigate({ name: 'playlist', id: p.id })} className="group text-left">
              <PlaylistCover covers={p.covers} className="aspect-square w-full rounded-2xl shadow-card transition-transform duration-300 group-hover:scale-[1.03]" />
              <p className="mt-2.5 truncate text-sm font-semibold text-ink-50">{p.name}</p>
              <p className="text-xs text-ink-400">{p.count} song{p.count === 1 ? '' : 's'}</p>
            </button>
          ))}
        </div>
      )}

      {/* Discover */}
      {discover && (
        <>
          <CollectionShelf title="Popular playlists" items={discover.playlists} />
          <CollectionShelf title="Top charts" items={discover.charts} />
        </>
      )}
    </div>
  );
});

import { Check, ChevronRight, Edit3, Headphones, Heart, ListMusic, Loader2, LogOut, Mic2, Music2, Settings, X } from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';
import { useCurrentUser, signOut, updateProfileName } from '../auth';
import { useRecentlyPlayed, useListenStats, type RecentPlay } from '../history';
import { useLikes } from '../likes';
import { useNav } from '../nav';
import { usePlayer } from '../player';
import { usePlaylists } from '../playlists';
import { getSongDetails, searchCollections } from '../saavn';
import { imgSize } from '../lib';
import { NoticeModal } from '../components/NoticeModal';

// ─── helpers ─────────────────────────────────────────────────────────────────

function timeAgo(ms: number): string {
  const mins = Math.floor((Date.now() - ms) / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function formatListenTime(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

const _artistPhotos = new Map<string, string | null>();

/** Round artist chip with their photo (looked up once, cached). */
function ArtistBubble({ name, onOpen }: { name: string; onOpen: () => void }) {
  const [photo, setPhoto] = useState<string | null | undefined>(_artistPhotos.get(name));
  useEffect(() => {
    if (_artistPhotos.has(name)) return;
    let alive = true;
    searchCollections(name).then(({ artists }) => {
      const a = artists.find(x => x.name.toLowerCase() === name.toLowerCase()) ?? artists[0];
      const url = a?.imageUrl || null;
      _artistPhotos.set(name, url);
      if (alive) setPhoto(url);
    }).catch(() => { _artistPhotos.set(name, null); if (alive) setPhoto(null); });
    return () => { alive = false; };
  }, [name]);
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return (
    <button onClick={onOpen} className="group w-20 shrink-0 text-center sm:w-24">
      <span className="mx-auto block h-20 w-20 overflow-hidden rounded-full shadow-lg ring-2 ring-white/10 transition-transform group-hover:scale-105 sm:h-24 sm:w-24">
        {photo
          ? <img src={photo} alt="" className="h-full w-full object-cover" />
          : <span className="grid h-full w-full place-items-center text-2xl font-bold text-white" style={{ background: `linear-gradient(135deg, hsl(${hue} 55% 40%), hsl(${(hue + 50) % 360} 50% 25%))` }}>{name.charAt(0)}</span>}
      </span>
      <span className="mt-2 block truncate text-xs font-semibold text-ink-100">{name}</span>
    </button>
  );
}

// ─── component ───────────────────────────────────────────────────────────────

export const AccountView = memo(function AccountView() {
  const user = useCurrentUser();
  const recentPlays = useRecentlyPlayed();
  const listenStats = useListenStats();
  const { likedSongs } = useLikes();
  const { playlists } = usePlaylists();
  const { navigate } = useNav();
  const { playSongs } = usePlayer();
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [editing, setEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState(user.name);
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState('');

  const topArtists = useMemo(() => {
    const counts = new Map<string, number>();
    const add = (raw: string, w: number) => {
      const name = raw.split(',')[0].trim();
      if (name && name !== 'Unknown') counts.set(name, (counts.get(name) ?? 0) + w);
    };
    recentPlays.forEach(p => add(p.artist, 2));
    likedSongs.forEach(s => add(s.artist, 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name]) => name);
  }, [recentPlays, likedSongs]);

  const bannerArt = recentPlays[0]?.imageUrl ?? likedSongs[0]?.imageUrl;

  const stats = [
    { label: 'Listening time', value: listenStats.totalSeconds >= 60 ? formatListenTime(listenStats.totalSeconds) : '0m', icon: Headphones, hue: 175 },
    { label: 'Liked songs', value: String(likedSongs.length), icon: Heart, hue: 340 },
    { label: 'Playlists', value: String(playlists.length), icon: ListMusic, hue: 260 },
    { label: 'Top artist', value: topArtists[0] ?? '—', icon: Mic2, hue: 30, small: true },
  ];

  const saveName = async () => {
    const name = nameDraft.trim();
    if (!name || name === user.name) { setEditing(false); return; }
    setSavingName(true); setNameError('');
    const { error } = await updateProfileName(name);
    setSavingName(false);
    if (error) setNameError(error); else setEditing(false);
  };

  const playRecent = async (item: RecentPlay) => {
    const song = await getSongDetails(item.songId);
    if (song) playSongs([song], song.id);
  };

  return (
    <div className="animate-fade-in mx-auto w-full max-w-5xl space-y-7 pb-12">

      {/* ── Profile banner ── */}
      <section className="relative overflow-hidden px-4 pb-6 pt-10 sm:mx-5 sm:rounded-3xl sm:border sm:border-white/[0.06] sm:px-8 sm:pt-12 lg:mx-8">
        {bannerArt && (
          <img src={imgSize(bannerArt, 50)} alt="" aria-hidden className="pointer-events-none absolute inset-0 h-full w-full scale-150 object-cover opacity-55 blur-3xl" />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-brand-500/20 via-ink-950/60 to-ink-950" />
        <div className="relative flex flex-col items-center gap-4 text-center sm:flex-row sm:items-end sm:text-left">
          <div className="relative shrink-0">
            {user.avatar ? (
              <img src={user.avatar} alt={user.name} referrerPolicy="no-referrer"
                className="h-28 w-28 rounded-full object-cover shadow-2xl ring-4 ring-white/10 sm:h-32 sm:w-32" />
            ) : (
              <div className="grid h-28 w-28 place-items-center rounded-full bg-gradient-to-br from-brand-400 to-accent-500 font-display text-5xl font-bold text-ink-950 shadow-2xl ring-4 ring-white/10 sm:h-32 sm:w-32">
                {user.name.charAt(0).toUpperCase() || '?'}
              </div>
            )}
          </div>
          <div className="w-full min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-white/60">Profile</p>
            {editing ? (
              <form onSubmit={(e) => { e.preventDefault(); saveName(); }} className="mt-2 flex items-center justify-center gap-2 sm:justify-start">
                <input autoFocus value={nameDraft} maxLength={60} onChange={(e) => setNameDraft(e.target.value)}
                  className="w-full max-w-sm rounded-xl border border-white/15 bg-white/[0.08] px-3 py-2 font-display text-2xl font-bold text-white outline-none focus:border-brand-400/60" />
                <button type="submit" aria-label="Save name" disabled={savingName} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-400 text-ink-950 disabled:opacity-60">
                  {savingName ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />}
                </button>
                <button type="button" aria-label="Cancel" onClick={() => { setEditing(false); setNameError(''); }} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/10 text-white">
                  <X size={18} />
                </button>
              </form>
            ) : (
              <button onClick={() => { setNameDraft(user.name); setEditing(true); }} className="group mt-1 inline-flex max-w-full items-center gap-2">
                <h1 className="truncate font-display text-3xl font-bold text-white sm:text-5xl">{user.name}</h1>
                <Edit3 size={16} className="shrink-0 text-white/40 transition group-hover:text-white" />
              </button>
            )}
            {nameError && <p className="mt-1 text-xs text-red-300">{nameError}</p>}
            <p className="mt-1 truncate text-sm text-white/65">{user.email}</p>
          </div>
        </div>

        {/* Shortcuts */}
        <div className="relative mt-6 grid grid-cols-3 gap-2 sm:max-w-md">
          {[
            { label: 'Liked', icon: Heart, go: () => navigate({ name: 'library' }) },
            { label: 'Playlists', icon: ListMusic, go: () => navigate({ name: 'playlists' }) },
            { label: 'Settings', icon: Settings, go: () => navigate({ name: 'settings' }) },
          ].map(({ label, icon: Icon, go }) => (
            <button key={label} onClick={go}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-white/10 px-3 py-2.5 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/15">
              <Icon size={15} /> {label}
            </button>
          ))}
        </div>
      </section>

      <div className="space-y-7 px-4 sm:px-5 lg:px-8">
        {/* ── Stats ── */}
        <section>
          <h2 className="mb-3 font-display text-lg font-bold text-ink-50">Your stats</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {stats.map(({ label, value, icon: Icon, hue, small }) => (
              <div key={label} className="relative overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.03] p-4">
                <div aria-hidden className="absolute -right-6 -top-6 h-20 w-20 rounded-full opacity-25 blur-2xl" style={{ background: `hsl(${hue} 70% 50%)` }} />
                <div className="relative grid h-9 w-9 place-items-center rounded-xl text-white" style={{ background: `linear-gradient(135deg, hsl(${hue} 60% 42%), hsl(${(hue + 30) % 360} 55% 28%))` }}>
                  <Icon size={17} />
                </div>
                <p className={`relative mt-3 truncate font-display font-bold text-ink-50 ${small ? 'text-base sm:text-lg' : 'text-2xl'}`}>{value}</p>
                <p className="relative mt-0.5 text-xs text-ink-400">{label}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ── Top artists ── */}
        {topArtists.length > 0 && (
          <section>
            <h2 className="mb-3 font-display text-lg font-bold text-ink-50">Your top artists</h2>
            <div className="no-scrollbar -mx-4 flex gap-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
              {topArtists.map(name => (
                <ArtistBubble key={name} name={name}
                  onOpen={() => import('../openArtist').then(m => m.openArtist(name, navigate))} />
              ))}
            </div>
          </section>
        )}

        {/* ── Recently played ── */}
        <section>
          <h2 className="mb-3 font-display text-lg font-bold text-ink-50">Recently played</h2>
          {recentPlays.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/5 bg-white/[0.03] py-10">
              <Music2 size={28} className="text-ink-600" />
              <p className="text-sm text-ink-500">Nothing played yet — start listening!</p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.03]">
              {recentPlays.slice(0, 10).map((item) => (
                <button key={`${item.songId}-${item.playedAt}`} onClick={() => playRecent(item)}
                  className="flex w-full items-center gap-3 border-b border-white/5 px-3 py-2.5 text-left transition-colors last:border-0 hover:bg-white/5 sm:px-4">
                  {item.imageUrl
                    ? <img src={imgSize(item.imageUrl, 150)} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                    : <div className="h-11 w-11 shrink-0 rounded-lg" style={{ background: `linear-gradient(135deg, hsl(${item.hue} 60% 40%), hsl(${(item.hue + 40) % 360} 55% 28%))` }} />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink-50">{item.title}</p>
                    <p className="truncate text-xs text-ink-400">{item.artist}</p>
                  </div>
                  <span className="shrink-0 text-xs text-ink-500">{timeAgo(item.playedAt)}</span>
                  <ChevronRight size={15} className="shrink-0 text-ink-600" />
                </button>
              ))}
            </div>
          )}
        </section>

        <button onClick={() => setShowSignOutConfirm(true)}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-red-500/20 bg-red-500/[0.06] px-4 py-3.5 text-sm font-semibold text-red-300 transition-colors hover:bg-red-500/10">
          <LogOut size={16} /> Sign out
        </button>
      </div>

      <NoticeModal open={showSignOutConfirm} onClose={() => setShowSignOutConfirm(false)} title="Sign out?" hideClose>
        <div className="space-y-4">
          <p className="text-sm text-ink-300">Your liked songs, playlists and history stay saved to your account and come back when you sign in again.</p>
          <div className="flex gap-2">
            <button onClick={() => { setShowSignOutConfirm(false); signOut(); }}
              className="flex-1 rounded-xl bg-red-500/20 px-4 py-2.5 text-sm font-semibold text-red-300 transition hover:bg-red-500/30">Sign out</button>
            <button onClick={() => setShowSignOutConfirm(false)}
              className="flex-1 rounded-xl bg-white/[0.07] px-4 py-2.5 text-sm font-semibold text-ink-200 transition hover:bg-white/[0.1]">Cancel</button>
          </div>
        </div>
      </NoticeModal>
    </div>
  );
});

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check, Copy, Crown, Headphones, Link2, ListMusic, Loader2, LogOut, Music2, Pause, Play,
  Plus, Search, Share2, SkipBack, SkipForward, Sparkles, UserPlus, Users, X,
} from 'lucide-react';
import { useRoom, MAX_MEMBERS, MIN_MEMBERS, type RoomUser } from '../room';
import { usePlayer, usePlayback } from '../player';
import { useCurrentUser } from '../auth';
import { searchSongs, dedupeSongs } from '../saavn';
import { Artwork } from '../components/Artwork';
import { formatTime, imgSize } from '../lib';
import { toast } from '../toast';
import { Portal } from '../components/Portal';
import type { Song } from '../types';

const SIZES = [2, 4, 6, 8, 12];

function hueOf(s: string) { return [...s].reduce((a, c) => a + c.charCodeAt(0), 0) % 360; }

function Avatar({ user, size = 40, ring = false }: { user: RoomUser; size?: number; ring?: boolean }) {
  return user.avatar ? (
    <img src={user.avatar} alt={user.name} referrerPolicy="no-referrer"
      className={`shrink-0 rounded-full object-cover ${ring ? 'ring-2 ring-ink-950' : ''}`} style={{ width: size, height: size }} />
  ) : (
    <span className={`grid shrink-0 place-items-center rounded-full font-bold text-white ${ring ? 'ring-2 ring-ink-950' : ''}`}
      style={{ width: size, height: size, fontSize: size * 0.4, background: `linear-gradient(135deg, hsl(${hueOf(user.name)} 60% 45%), hsl(${(hueOf(user.name) + 50) % 360} 55% 30%))` }}>
      {user.name.charAt(0).toUpperCase()}
    </span>
  );
}

function AvatarStack({ members, max = 5 }: { members: RoomUser[]; max?: number }) {
  return (
    <div className="flex -space-x-2.5">
      {members.slice(0, max).map(m => <Avatar key={m.id} user={m} size={32} ring />)}
      {members.length > max && (
        <span className="grid h-8 w-8 place-items-center rounded-full bg-white/15 text-[11px] font-bold text-white ring-2 ring-ink-950">+{members.length - max}</span>
      )}
    </div>
  );
}

/** Progress of the local player (own 60fps subscription). */
const LiveProgress = memo(function LiveProgress({ fallback }: { fallback: number }) {
  const { position, duration } = usePlayback();
  const d = duration || fallback || 1;
  return (
    <div className="w-full">
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
        <div className="h-full rounded-full bg-white transition-[width] duration-300" style={{ width: `${Math.min(100, (position / d) * 100)}%` }} />
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] font-medium tabular-nums text-white/60">
        <span>{formatTime(position)}</span><span>{formatTime(d)}</span>
      </div>
    </div>
  );
});

function roomLink(code: string) {
  return `${window.location.origin}/?room=${code}`;
}

// ─── Add songs sheet ──────────────────────────────────────────────────────────
function AddSongsSheet({ queueIds, onPlayNow, onAdd, onClose }: {
  queueIds: Set<string>; onPlayNow: (s: Song) => void; onAdd: (s: Song) => void; onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Song[]>([]);
  const [loading, setLoading] = useState(false);
  const [added, setAdded] = useState<Set<string>>(new Set());

  useEffect(() => {
    const term = q.trim();
    if (!term) { setResults([]); setLoading(false); return; }
    setLoading(true);
    const t = setTimeout(async () => {
      const list = await searchSongs(term, 25).catch(() => [] as Song[]);
      setResults(dedupeSongs(list));
      setLoading(false);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    document.addEventListener('keydown', h, true);
    return () => document.removeEventListener('keydown', h, true);
  }, [onClose]);

  return (
    <Portal>
    <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label="Add songs">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-fade-in" onClick={onClose} />
      <div className="relative z-10 flex h-[85dvh] w-full flex-col overflow-hidden rounded-t-[26px] border border-white/10 bg-ink-900/95 shadow-2xl backdrop-blur-2xl animate-sheet-up sm:h-[75dvh] sm:max-w-lg sm:rounded-3xl sm:animate-sheet-in">
        <div className="mx-auto mt-3 h-[5px] w-10 rounded-full bg-white/20 sm:hidden" />
        <div className="flex items-center gap-3 px-4 pb-3 pt-3 sm:pt-5">
          <div className="relative flex-1">
            <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-400" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search songs to add…"
              className="h-12 w-full rounded-full border border-white/10 bg-white/[0.07] pl-11 pr-4 text-[15px] text-ink-50 outline-none placeholder:text-ink-400 focus:border-brand-400/50" />
          </div>
          <button onClick={onClose} aria-label="Close" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 text-white/80 hover:bg-white/20">
            <X size={18} />
          </button>
        </div>
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          {!q.trim() && (
            <div className="flex flex-col items-center gap-2 px-6 py-16 text-center text-ink-400">
              <Music2 size={28} />
              <p className="text-sm">Find a song — play it for everyone, or add it to the queue.</p>
            </div>
          )}
          {loading && <div className="flex justify-center py-10"><Loader2 size={22} className="animate-spin text-brand-400" /></div>}
          {!loading && q.trim() && results.length === 0 && <p className="py-10 text-center text-sm text-ink-400">No songs found</p>}
          {!loading && results.map(s => {
            const inQueue = queueIds.has(s.id) || added.has(s.id);
            return (
              <div key={s.id} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-white/[0.05]">
                <Artwork title={s.title} hue={s.hue} hue2={s.hue2} imageUrl={s.imageUrl} className="h-12 w-12 shrink-0" rounded="rounded-lg" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink-50">{s.title}</p>
                  <p className="truncate text-xs text-ink-400">{s.artist}</p>
                </div>
                <button onClick={() => { onPlayNow(s); onClose(); }} aria-label={`Play ${s.title} now`}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-400 text-ink-950 transition hover:scale-105">
                  <Play size={15} className="translate-x-[1px] fill-ink-950" />
                </button>
                <button onClick={() => { if (!inQueue) { onAdd(s); setAdded(a => new Set(a).add(s.id)); } }} disabled={inQueue}
                  aria-label={inQueue ? 'In queue' : `Add ${s.title} to queue`}
                  className={`grid h-9 w-9 shrink-0 place-items-center rounded-full transition ${inQueue ? 'bg-brand-400/15 text-brand-300' : 'bg-white/10 text-white hover:bg-white/20'}`}>
                  {inQueue ? <Check size={16} /> : <Plus size={16} />}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
    </Portal>
  );
}

// ─── Lobby ────────────────────────────────────────────────────────────────────
function Lobby({ onCreate, onJoin, loading, error, initialCode }: {
  onCreate: (size: number) => void; onJoin: (code: string) => void; loading: boolean; error: string | null; initialCode: string;
}) {
  const [size, setSize] = useState(MAX_MEMBERS);
  const [code, setCode] = useState(initialCode);
  const [action, setAction] = useState<'create' | 'join' | null>(null);
  const valid = code.trim().length === 6;

  return (
    <div className="animate-fade-in space-y-6 px-3 pb-12 sm:px-5 lg:px-8">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl border border-white/[0.06] bg-gradient-to-br from-brand-500/25 via-ink-900 to-accent-500/15 p-6 sm:p-9">
        <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 h-56 w-56 rounded-full bg-brand-400/20 blur-3xl" />
        <div className="relative max-w-xl">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-brand-200"><Sparkles size={13} /> Rooms</span>
          <h1 className="mt-3 font-display text-3xl font-bold leading-tight text-white sm:text-4xl">Listen together, in sync</h1>
          <p className="mt-2 text-sm text-ink-200 sm:text-base">Start a room, share the code, and everyone hears the same song at the same moment — anyone can add songs, skip or pause.</p>
        </div>
      </section>

      {error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          <X size={16} className="shrink-0" /> {error}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {/* Create */}
        <section className="flex flex-col rounded-3xl border border-white/[0.06] bg-white/[0.03] p-5 sm:p-6">
          <div className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-400/15 text-brand-300"><Headphones size={22} /></div>
          <h2 className="mt-4 font-display text-xl font-bold text-ink-50">Start a room</h2>
          <p className="mt-1 text-sm text-ink-400">You'll be the host. Pick how many people can join.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {SIZES.map(n => (
              <button key={n} onClick={() => setSize(n)}
                className={`rounded-full px-4 py-2 text-sm font-semibold transition ${size === n ? 'bg-ink-50 text-ink-950' : 'bg-white/[0.07] text-ink-200 hover:bg-white/[0.12]'}`}>
                {n} people
              </button>
            ))}
          </div>
          <button onClick={() => { setAction('create'); onCreate(size); }} disabled={loading}
            className="mt-6 flex h-12 items-center justify-center gap-2 rounded-2xl bg-brand-400 text-[15px] font-bold text-ink-950 shadow-glow transition hover:brightness-110 active:scale-[0.98] disabled:opacity-60 md:mt-auto">
            {loading && action === 'create' ? <Loader2 size={18} className="animate-spin" /> : <Plus size={18} />} Create room
          </button>
        </section>

        {/* Join */}
        <section className="flex flex-col rounded-3xl border border-white/[0.06] bg-white/[0.03] p-5 sm:p-6">
          <div className="grid h-11 w-11 place-items-center rounded-2xl bg-accent-500/15 text-accent-300"><UserPlus size={22} /></div>
          <h2 className="mt-4 font-display text-xl font-bold text-ink-50">Join a room</h2>
          <p className="mt-1 text-sm text-ink-400">Enter the 6-character code your friend shared.</p>
          <form onSubmit={(e) => { e.preventDefault(); if (valid) { setAction('join'); onJoin(code); } }} className="mt-4">
            <input value={code} maxLength={6} autoCapitalize="characters" autoComplete="off" spellCheck={false}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} placeholder="ABC123"
              className="h-14 w-full rounded-2xl border border-white/10 bg-white/[0.06] text-center font-mono text-2xl font-bold uppercase tracking-[0.45em] text-ink-50 outline-none placeholder:text-ink-600 focus:border-brand-400/50" />
            <button type="submit" disabled={!valid || loading}
              className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-white text-[15px] font-bold text-ink-950 transition hover:bg-ink-100 active:scale-[0.98] disabled:opacity-40">
              {loading && action === 'join' ? <Loader2 size={18} className="animate-spin" /> : <Users size={18} />} Join room
            </button>
          </form>
        </section>
      </div>

      {/* How it works */}
      <section className="grid gap-3 sm:grid-cols-3">
        {[
          { icon: Plus, title: 'Create', text: 'Start a room and get a code' },
          { icon: Share2, title: 'Share', text: 'Send the code or link to friends' },
          { icon: Headphones, title: 'Vibe together', text: 'Everyone hears the same beat' },
        ].map(({ icon: Icon, title, text }, i) => (
          <div key={title} className="flex items-center gap-3 rounded-2xl bg-white/[0.03] px-4 py-3.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/[0.07] text-sm font-bold text-ink-100">{i + 1}</span>
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-ink-50"><Icon size={14} className="text-brand-300" /> {title}</p>
              <p className="truncate text-xs text-ink-400">{text}</p>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}

// ─── Room view ────────────────────────────────────────────────────────────────
export function RoomView() {
  const room = useRoom();
  const { roomState, isLoading, error, isHost } = room;
  const { current, isPlaying } = usePlayer();
  const user = useCurrentUser();
  const [tab, setTab] = useState<'queue' | 'people'>('queue');
  const [addOpen, setAddOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [urlCode] = useState(() => {
    const c = new URLSearchParams(window.location.search).get('room') ?? '';
    return c.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  });
  const triedRef = useRef(false);
  const prevSongRef = useRef<string | null>(null);

  // Restore the room after a reload, or join from a shared ?room=CODE link
  useEffect(() => {
    if (triedRef.current || roomState) return;
    triedRef.current = true;
    if (urlCode.length === 6) {
      room.joinRoom(urlCode).finally(() => {
        const url = new URL(window.location.href);
        url.searchParams.delete('room');
        history.replaceState(history.state, '', url.pathname + url.search + url.hash);
      });
      return;
    }
    let saved: string | null = null;
    try { saved = sessionStorage.getItem('vibify-room-id'); } catch { /* ignore */ }
    if (saved) room.restoreRoom(saved);
  }, [roomState, urlCode, room]);

  // "Riya played …" notices
  useEffect(() => {
    const song = roomState?.currentSong;
    if (!song) return;
    if (prevSongRef.current && prevSongRef.current !== song.id && roomState?.status === 'playing') {
      const who = roomState.members.find(m => m.id === roomState.lastChangedBy);
      toast(`${who ? (who.id === user.id ? 'You' : who.name.split(' ')[0]) : 'Someone'} played "${song.title}"`);
    }
    prevSongRef.current = song.id;
  }, [roomState?.currentSong?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const queueIds = useMemo(() => new Set(roomState?.queue.map(s => s.id) ?? []), [roomState?.queue]);

  if (!roomState) {
    return (
      <Lobby
        initialCode={urlCode}
        loading={isLoading}
        error={error}
        onCreate={(n) => room.createRoom(n)}
        onJoin={(c) => room.joinRoom(c)}
      />
    );
  }

  const { code, members, maxMembers, status, queue, currentIndex, currentSong } = roomState;
  const live = status === 'playing';
  const hostMember = members.find(m => m.id === roomState.hostId);
  const changedBy = members.find(m => m.id === roomState.lastChangedBy);
  const playingHere = live && roomState.isPlaying;
  const inSync = !!currentSong && current?.id === currentSong.id;

  const copyCode = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* ignore */ }
  };
  const share = async () => {
    const url = roomLink(code);
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    try {
      if (nav.share) await nav.share({ title: 'Join my Vibify room', text: `Listen with me on Vibify — code ${code}`, url });
      else { await navigator.clipboard.writeText(url); toast('Invite link copied'); }
    } catch { /* cancelled */ }
  };

  return (
    <div className="animate-fade-in space-y-5 px-3 pb-12 sm:px-5 lg:px-8">
      {/* Header */}
      <section className="flex flex-wrap items-center gap-3 rounded-3xl border border-white/[0.06] bg-white/[0.03] p-3 pl-4 sm:p-4 sm:pl-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {live ? (
              <span className="flex items-center gap-1.5 rounded-full bg-red-500/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-red-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-400" /> Live
              </span>
            ) : (
              <span className="rounded-full bg-amber-400/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-200">Waiting</span>
            )}
            <span className="text-xs text-ink-400">{members.length}/{maxMembers} listening</span>
          </div>
          <button onClick={copyCode} className="mt-1 flex items-center gap-2 font-mono text-2xl font-bold tracking-[0.25em] text-ink-50" aria-label="Copy room code">
            {code}
            {copied ? <Check size={16} className="text-brand-300" /> : <Copy size={15} className="text-ink-400" />}
          </button>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div className="hidden sm:block"><AvatarStack members={members} /></div>
          <button onClick={share} className="flex h-10 items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 text-sm font-semibold text-ink-100 hover:bg-white/[0.14]">
            <Share2 size={15} /> <span className="hidden sm:inline">Invite</span>
          </button>
          {confirmLeave ? (
            <span className="flex items-center gap-1.5">
              <button onClick={() => room.leaveRoom()} className="h-10 rounded-full bg-red-500 px-3.5 text-sm font-semibold text-white">Leave</button>
              <button onClick={() => setConfirmLeave(false)} aria-label="Cancel" className="grid h-10 w-10 place-items-center rounded-full bg-white/[0.08] text-ink-100"><X size={16} /></button>
            </span>
          ) : (
            <button onClick={() => setConfirmLeave(true)} aria-label="Leave room"
              className="grid h-10 w-10 place-items-center rounded-full bg-white/[0.08] text-ink-200 hover:bg-red-500/15 hover:text-red-300">
              <LogOut size={16} />
            </button>
          )}
        </div>
      </section>

      {error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          <span className="flex-1">{error}</span>
          <button onClick={room.clearError} aria-label="Dismiss"><X size={15} /></button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        {/* Stage */}
        <section className="relative min-w-0 overflow-hidden rounded-3xl border border-white/[0.06]">
          {currentSong?.imageUrl && (
            <img src={imgSize(currentSong.imageUrl, 50)} alt="" aria-hidden className="pointer-events-none absolute inset-0 h-full w-full scale-150 object-cover opacity-50 blur-3xl" />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-ink-950/60 to-ink-950/90" />

          {!live ? (
            <div className="relative flex flex-col items-center px-6 py-10 text-center sm:py-14">
              <div className="relative">
                <div className="absolute inset-0 animate-ping rounded-full bg-brand-400/20" />
                <div className="relative grid h-20 w-20 place-items-center rounded-full bg-brand-400/15 text-brand-300"><Users size={34} /></div>
              </div>
              <h2 className="mt-6 font-display text-2xl font-bold text-white">
                {members.length < MIN_MEMBERS ? 'Waiting for friends…' : 'Everyone’s here!'}
              </h2>
              <p className="mt-1 max-w-sm text-sm text-ink-300">
                {isHost
                  ? members.length < MIN_MEMBERS ? 'Share the code below. The music starts automatically when someone joins — or start it now.' : 'Starting in a moment…'
                  : `${hostMember?.name.split(' ')[0] ?? 'The host'} will start the music soon.`}
              </p>
              <button onClick={share} className="mt-5 flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 font-mono text-lg font-bold tracking-[0.3em] text-white hover:bg-white/15">
                <Link2 size={16} /> {code}
              </button>
              <div className="mt-6"><AvatarStack members={members} max={8} /></div>
              {isHost && (
                <button onClick={() => room.startRoom()}
                  className="mt-7 flex items-center gap-2 rounded-full bg-brand-400 px-6 py-3 text-sm font-bold text-ink-950 shadow-glow transition hover:scale-105 active:scale-95">
                  <Play size={16} className="translate-x-[1px] fill-ink-950" /> Start now
                </button>
              )}
            </div>
          ) : currentSong && (
            <div className="relative flex flex-col items-center p-6 sm:p-8">
              <div className="aspect-square w-full max-w-[min(280px,70vw)] overflow-hidden rounded-2xl shadow-2xl ring-1 ring-white/10">
                <Artwork title={currentSong.title} hue={currentSong.hue} hue2={currentSong.hue2} imageUrl={currentSong.imageUrl} className="h-full w-full" rounded="rounded-2xl" hiRes />
              </div>
              <div className="mt-5 w-full max-w-[360px] text-center">
                <p className="truncate font-display text-xl font-bold text-white sm:text-2xl">{currentSong.title}</p>
                <p className="mt-0.5 truncate text-sm text-white/65">{currentSong.artist}</p>
                {changedBy && (
                  <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white/75">
                    <Avatar user={changedBy} size={16} /> Played by {changedBy.id === user.id ? 'you' : changedBy.name.split(' ')[0]}
                  </p>
                )}
              </div>
              <div className="mt-5 w-full max-w-[360px]">
                {inSync ? <LiveProgress fallback={currentSong.duration} /> : (
                  <p className="text-center text-xs text-white/55"><Loader2 size={12} className="mr-1 inline animate-spin" /> Syncing with the room…</p>
                )}
              </div>
              <div className="mt-4 flex items-center gap-5">
                <button onClick={() => room.playPrevious()} aria-label="Previous" className="grid h-12 w-12 place-items-center rounded-full text-white transition hover:bg-white/10 active:scale-95">
                  <SkipBack size={24} className="fill-current" />
                </button>
                <button onClick={() => room.togglePlayPause()} aria-label={playingHere ? 'Pause for everyone' : 'Play for everyone'}
                  className="grid h-16 w-16 place-items-center rounded-full bg-white text-ink-950 shadow-xl transition hover:scale-105 active:scale-95">
                  {playingHere ? <Pause size={26} className="fill-ink-950" /> : <Play size={26} className="translate-x-[2px] fill-ink-950" />}
                </button>
                <button onClick={() => room.playNext()} aria-label="Next" className="grid h-12 w-12 place-items-center rounded-full text-white transition hover:bg-white/10 active:scale-95">
                  <SkipForward size={24} className="fill-current" />
                </button>
              </div>
              <p className="mt-3 text-[11px] text-white/45">Controls change the music for everyone in the room</p>
            </div>
          )}
        </section>

        {/* Queue / people */}
        <section className="flex min-h-0 min-w-0 flex-col rounded-3xl border border-white/[0.06] bg-white/[0.03] p-3 sm:p-4">
          <div className="mb-3 flex items-center gap-2">
            {([['queue', `Queue · ${queue.length}`, ListMusic], ['people', `People · ${members.length}`, Users]] as const).map(([id, label, Icon]) => (
              <button key={id} onClick={() => setTab(id)}
                className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition ${tab === id ? 'bg-ink-50 text-ink-950' : 'bg-white/[0.06] text-ink-200 hover:bg-white/[0.1]'}`}>
                <Icon size={14} /> {label}
              </button>
            ))}
            {tab === 'queue' && (
              <button onClick={() => setAddOpen(true)}
                className="ml-auto flex items-center gap-1.5 rounded-full bg-brand-400 px-3.5 py-2 text-sm font-bold text-ink-950 transition hover:brightness-110">
                <Plus size={15} /> Add songs
              </button>
            )}
          </div>

          {tab === 'queue' ? (
            queue.length === 0 ? (
              <button onClick={() => setAddOpen(true)}
                className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-white/15 px-6 py-12 text-center text-ink-400 transition hover:border-brand-400/40 hover:text-ink-200">
                <Music2 size={26} />
                <span className="text-sm font-semibold">The queue is empty</span>
                <span className="text-xs">Add songs — everyone in the room can.</span>
              </button>
            ) : (
              <ul className="no-scrollbar max-h-[60vh] space-y-0.5 overflow-y-auto">
                {queue.map((s, i) => {
                  const isNow = live && i === currentIndex;
                  return (
                    <li key={`${s.id}-${i}`} className={`group flex items-center gap-3 rounded-xl px-2 py-2 transition-colors ${isNow ? 'bg-brand-400/10' : 'hover:bg-white/[0.05]'}`}>
                      <button onClick={() => room.playFromQueue(i)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={`Play ${s.title} for everyone`}>
                        <span className="w-5 shrink-0 text-center text-xs font-semibold tabular-nums text-ink-400">
                          {isNow && isPlaying ? (
                            <span className="flex h-3.5 items-end justify-center gap-[2px]">
                              {[0.6, 1, 0.4].map((h, j) => <span key={j} className="w-[2px] rounded-full bg-brand-400 animate-bar-rise" style={{ height: `${h * 100}%`, animationDelay: `${j * 0.15}s` }} />)}
                            </span>
                          ) : i + 1}
                        </span>
                        <Artwork title={s.title} hue={s.hue} hue2={s.hue2} imageUrl={s.imageUrl} className="h-11 w-11 shrink-0" rounded="rounded-lg" />
                        <span className="min-w-0 flex-1">
                          <span className={`block truncate text-sm font-semibold ${isNow ? 'text-brand-300' : 'text-ink-50'}`}>{s.title}</span>
                          <span className="block truncate text-xs text-ink-400">{s.artist}</span>
                        </span>
                      </button>
                      {!isNow && (
                        <button onClick={() => room.removeFromQueue(i)} aria-label={`Remove ${s.title}`}
                          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-400 transition hover:bg-white/10 hover:text-ink-50 lg:opacity-0 lg:group-hover:opacity-100">
                          <X size={16} />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )
          ) : (
            <ul className="space-y-1">
              {members.map(m => (
                <li key={m.id} className="flex items-center gap-3 rounded-xl px-2 py-2">
                  <Avatar user={m} size={40} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink-50">{m.name}{m.id === user.id && <span className="ml-1.5 text-xs font-medium text-ink-400">(you)</span>}</span>
                    <span className="block text-xs text-ink-400">{m.id === roomState.hostId ? 'Host' : 'Listening'}</span>
                  </span>
                  {m.id === roomState.hostId && <Crown size={16} className="text-amber-300" />}
                </li>
              ))}
              {members.length < maxMembers && (
                <li>
                  <button onClick={share} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-ink-300 hover:bg-white/[0.05]">
                    <span className="grid h-10 w-10 place-items-center rounded-full border border-dashed border-white/20"><UserPlus size={16} /></span>
                    <span className="text-sm font-semibold">Invite friends · {maxMembers - members.length} spots left</span>
                  </button>
                </li>
              )}
            </ul>
          )}
        </section>
      </div>

      {addOpen && (
        <AddSongsSheet
          queueIds={queueIds}
          onPlayNow={(s) => room.playSongNow(s)}
          onAdd={(s) => { room.addToQueue(s); toast(`Added "${s.title}"`); }}
          onClose={() => setAddOpen(false)}
        />
      )}
    </div>
  );
}

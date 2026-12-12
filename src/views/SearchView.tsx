import { Loader2, Mic, MicOff, Music2, Play, Search as SearchIcon, X, Clock, ChevronRight } from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { usePlayer } from '../player';
import type { Song } from '../types';
import { Artwork } from '../components/Artwork';
import { formatTime } from '../lib';
import { searchSongs, getArtistSongs, searchSongsPage, searchCollections, dedupeSongs, getTrending, type Collection } from '../saavn';
import { getCachedSearch, setCachedSearch } from '../searchCache';
import { getLikedSongs } from '../likes';
import { CollectionCard, CollectionShelf } from '../components/CollectionCard';
import { useNav } from '../nav';
import { SongMoreButton } from '../components/SongMenu';
import { Portal } from '../components/Portal';
import { hasNativeVoice, NativeSpeechRecognition } from '../nativeVoice';

/** Browser speech recognition, or the app's native one inside the Vibify app. */
function getSpeechCtor(): SpeechRecognitionConstructor | undefined {
  // In the app, always use the app's own recogniser: the Android WebView exposes
  // webkitSpeechRecognition but never gets the microphone, so it always says
  // "permission denied" even after the user allowed it.
  if (hasNativeVoice()) return NativeSpeechRecognition as unknown as SpeechRecognitionConstructor;
  if (window.ReactNativeWebView) return undefined;
  return window.SpeechRecognition || window.webkitSpeechRecognition;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((event: {
    results: ArrayLike<ArrayLike<{ transcript: string; confidence: number }> & { isFinal: boolean }>;
  }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

interface SpeechRecognitionConstructor {
  new (): SpeechRecognitionLike;
}

declare global {
  interface Window {
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
    SpeechRecognition?: SpeechRecognitionConstructor;
  }
}

// ─── Recent searches (kept across visits) ────────────────────────────────────
const RECENT_KEY = 'vibify-recent-searches';
const MAX_RECENT = 8;

function getRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function removeRecentSearch(q: string) {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(getRecentSearches().filter(s => s !== q))); } catch { /* ignore */ }
}

function saveRecentSearch(q: string) {
  try {
    const list = getRecentSearches().filter(s => s.toLowerCase() !== q.toLowerCase());
    list.unshift(q);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, MAX_RECENT)));
  } catch { /* ignore */ }
}

// ─── Dedup helper ─────────────────────────────────────────────────────────────
// Same recording listed several times (film album + compilations) → keep one,
// preferring the original album so the song shows its own artwork.
function deduplicateSongs(songs: Song[]): Song[] {
  return dedupeSongs(songs);
}

const GENRES = [
  { label: 'Bollywood',    query: 'bollywood hits',               hue: 340, icon: '🎬' },
  { label: 'English Pop',  query: 'taylor swift ed sheeran pop',  hue: 240, icon: '🎵' },
  { label: 'K-Pop',        query: 'bts blackpink kpop',           hue: 320, icon: '✨' },
  { label: 'Punjabi',      query: 'punjabi hits diljit',          hue: 30,  icon: '🥁' },
  { label: 'Lo-fi',        query: 'lofi chill beats',             hue: 200, icon: '🌙' },
  { label: 'Romantic',     query: 'romantic hindi songs',         hue: 0,   icon: '💕' },
  { label: 'Party',        query: 'party songs bollywood',        hue: 260, icon: '🎉' },
  { label: 'Hip-Hop',      query: 'hip hop rap english',          hue: 280, icon: '🎤' },
  { label: 'Sad Songs',    query: 'sad hindi songs',              hue: 230, icon: '💔' },
  { label: 'Sufi',         query: 'sufi songs qawwali',           hue: 150, icon: '🕊️' },
  { label: 'Workout',      query: 'workout gym motivation songs',  hue: 90,  icon: '💪' },
  { label: 'Chill',        query: 'chill vibes acoustic',         hue: 175, icon: '😌' },
  { label: 'Retro',        query: 'old hindi songs retro',        hue: 170, icon: '📻' },
  { label: 'Rock',         query: 'rock songs linkin park',       hue: 120, icon: '🎸' },
  { label: 'Arijit Singh', query: 'arijit singh',                 hue: 210, icon: '🎙️' },
  { label: 'Taylor Swift', query: 'taylor swift',                 hue: 130, icon: '🌟' },
  { label: 'Devotional',   query: 'bhakti devotional songs',      hue: 25,  icon: '🪔' },
  { label: 'Indie',        query: 'indie hindi songs',            hue: 190, icon: '🎧' },
];

// ─── Module-level search cache ────────────────────────────────────────────────
const _searchCache = new Map<string, Song[]>();

// Instant local matches come from the user's liked songs (real tracks)
function searchableSongs() {
  return getLikedSongs().map(song => ({
    song,
    hay: `${song.title} ${song.artist} ${song.album} ${song.genre}`.toLowerCase(),
  }));
}

// Remember the last search so coming back from an album/artist restores it
let _lastQuery = '';
let _trendLang = 'hindi';
const TREND_LANGS = [
  ['hindi', 'Hindi'], ['punjabi', 'Punjabi'], ['english', 'English'], ['tamil', 'Tamil'],
  ['telugu', 'Telugu'], ['bhojpuri', 'Bhojpuri'], ['haryanvi', 'Haryanvi'],
] as const;
const PAGE_SIZE = 30;

// ─── Skeleton rows ────────────────────────────────────────────────────────────
const SkeletonRows = memo(function SkeletonRows({ count }: { count: number }) {
  return (
    <div className="space-y-1">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-xl px-3 py-2.5">
          <div className="w-5 shrink-0" />
          <div className="h-11 w-11 shrink-0 animate-pulse rounded-xl bg-ink-800" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-3/5 animate-pulse rounded-lg bg-ink-800" />
            <div className="h-2.5 w-2/5 animate-pulse rounded-lg bg-ink-900" />
          </div>
        </div>
      ))}
    </div>
  );
});

// ─── Song row ─────────────────────────────────────────────────────────────────
const SongRow = memo(function SongRow({
  song, index, isCurrent, isPlaying, onPlay,
}: {
  song: Song; index: number; isCurrent: boolean; isPlaying: boolean; onPlay: () => void;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onPlay}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPlay(); } }}
      className={`group flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left
        transition-colors hover:bg-white/[0.06] active:bg-white/10
        ${isCurrent ? 'bg-brand-500/10' : ''}`}
    >
      {/* Index / eq bars */}
      <div className="w-5 shrink-0 text-center">
        {isCurrent && isPlaying ? (
          <span className="flex items-end justify-center gap-[2px] h-3.5">
            {[0.5, 1, 0.6].map((h, j) => (
              <span key={j} className="w-[2px] rounded-full bg-brand-400 animate-bar-rise"
                style={{ height: `${h * 100}%`, animationDelay: `${j * 0.18}s` }} />
            ))}
          </span>
        ) : (
          <span className={`text-xs tabular-nums ${isCurrent ? 'text-brand-400' : 'text-ink-500'} group-hover:hidden`}>
            {index + 1}
          </span>
        )}
        {!(isCurrent && isPlaying) && (
          <Play size={12} className="hidden fill-ink-50 text-ink-50 group-hover:block mx-auto" />
        )}
      </div>

      {/* Artwork */}
      <div className="relative shrink-0">
        <Artwork title={song.title} hue={song.hue} hue2={song.hue2} imageUrl={song.imageUrl}
          className="h-11 w-11 sm:h-12 sm:w-12" rounded="rounded-xl" />
        {isCurrent && isPlaying && (
          <div className="absolute inset-0 rounded-xl bg-black/30" />
        )}
      </div>

      {/* Info */}
      <div className="min-w-0 flex-1">
        <p className={`truncate text-sm font-semibold leading-tight
          ${isCurrent ? 'text-brand-400' : 'text-ink-50'}`}>
          {song.title}
        </p>
        <p className="mt-0.5 truncate text-xs text-ink-400">
          {song.artist}
        </p>
      </div>

      {/* Duration — hidden on mobile */}
      <span className="hidden shrink-0 text-xs tabular-nums text-ink-600 sm:block">
        {formatTime(song.duration)}
      </span>
      <SongMoreButton song={song} />
    </div>
  );
});

// ─── Recent search item ───────────────────────────────────────────────────────
const RecentItem = memo(function RecentItem({
  text, active, onSelect,
}: {
  text: string; active: boolean; onSelect: () => void;
}) {
  return (
    <button
      onClick={onSelect}
      className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors
        ${active ? 'bg-white/10 text-ink-50' : 'text-ink-200 hover:bg-white/5'}`}
    >
      <Clock size={14} className="shrink-0 text-ink-400" />
      <span className="truncate">{text}</span>
    </button>
  );
});

// ─── Main view ────────────────────────────────────────────────────────────────
export const SearchView = memo(function SearchView() {
  const [query, setQuery] = useState(_lastQuery);
  const [filter, setFilter] = useState<'all' | 'songs' | 'artists' | 'albums' | 'playlists'>('all');
  const [recentList, setRecentList] = useState<string[]>(() => getRecentSearches());
  const { navigate } = useNav();
  const [results, setResults] = useState<Song[]>([]);
  const [collections, setCollections] = useState<{ albums: Collection[]; artists: Collection[]; playlists: Collection[] } | null>(null);
  const [page, setPage] = useState(1);
  const [totalRemote, setTotalRemote] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  // Recent searches — shown as dropdown only when input is empty + focused
  const [recents, setRecents] = useState<string[]>([]);
  const [showRecents, setShowRecents] = useState(false);
  const [activeRecentIdx, setActiveRecentIdx] = useState(-1);
  const [dropdownPos, setDropdownPos] = useState({ top: 0, left: 0, width: 0 });

  // Browse all
  const [trendLang, setTrendLang] = useState(_trendLang);
  const [showAllTrending, setShowAllTrending] = useState(false);
  const [browseAll, setBrowseAll] = useState<Song[]>(() => _searchCache.get(`__trend__${_trendLang}`) ?? []);
  const [browseLoading, setBrowseLoading] = useState(_searchCache.get(`__trend__${_trendLang}`) == null);
  useEffect(() => { _trendLang = trendLang; setShowAllTrending(false); }, [trendLang]);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<(() => void) | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const recentsRef = useRef<HTMLDivElement>(null);

  const { playSongs, current, isPlaying, togglePlay } = usePlayer();

  // Update dropdown position whenever it opens (fixed positioning needs viewport coords)
  useLayoutEffect(() => {
    if (!showRecents || !inputRef.current) return;
    const rect = inputRef.current.getBoundingClientRect();
    setDropdownPos({ top: rect.bottom + 8, left: rect.left, width: rect.width });

    // Reposition on scroll or resize while open
    const reposition = () => {
      if (!inputRef.current) return;
      const r = inputRef.current.getBoundingClientRect();
      setDropdownPos({ top: r.bottom + 8, left: r.left, width: r.width });
    };
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [showRecents]);

  // ── Local fuzzy search ────────────────────────────────────────────────────
  const localSearch = useCallback((text: string, limit = 20) => {
    const terms = text.toLowerCase().split(/\s+/).filter(t => t.length >= 2);
    if (!terms.length) return [];
    return searchableSongs()
      .map(({ song, hay }) => {
        let score = 0;
        for (const t of terms) {
          if (!hay.includes(t)) return null;
          score += hay.split(t).length - 1;
          if (hay.startsWith(t) || hay.includes(' ' + t)) score += 2;
        }
        return { song, score };
      })
      .filter((x): x is { song: Song; score: number } => x !== null)
      .sort((a, b) => b.score - a.score)
      .map(x => x.song)
      .slice(0, limit);
  }, []);

  // ── Trending now — JioSaavn's live chart per language ─────────────────────
  useEffect(() => {
    const key = `__trend__${trendLang}`;
    const hit = _searchCache.get(key);
    if (hit) { setBrowseAll(hit); setBrowseLoading(false); return; }
    let alive = true;
    setBrowseLoading(true);
    getTrending(trendLang)
      .then(list => {
        const songs = deduplicateSongs(list);
        _searchCache.set(key, songs);
        if (alive) setBrowseAll(songs);
      })
      .catch(() => { if (alive) setBrowseAll([]); })
      .finally(() => { if (alive) setBrowseLoading(false); });
    return () => { alive = false; };
  }, [trendLang]);

  // ── "Go to artist" event ──────────────────────────────────────────────────
  useEffect(() => {
    const handler = async (e: Event) => {
      const artist = (e as CustomEvent<string>).detail;
      if (!artist) return;
      setQuery(artist);
      setShowRecents(false);
      setLoading(true);
      setSearched(false);
      const cached = _searchCache.get(artist);
      if (cached) {
        setResults(cached); setSearched(true); setLoading(false); return;
      }
      try {
        const remote = await searchSongs(artist, 20);
        const local = localSearch(artist, 20);
        const remoteIds = new Set(remote.map(s => s.id));
        const merged = [...remote, ...local.filter(s => !remoteIds.has(s.id))];
        const next = deduplicateSongs(merged.length > 0 ? merged : local);
        _searchCache.set(artist, next);
        setResults(next);
      } catch {
        setResults(deduplicateSongs(localSearch(artist, 20)));
      } finally {
        setSearched(true); setLoading(false);
      }
    };
    window.addEventListener('vibify-search', handler);
    return () => window.removeEventListener('vibify-search', handler);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Voice recognition ─────────────────────────────────────────────────────
  useEffect(() => {
    const Ctor = getSpeechCtor();
    if (!Ctor) { setVoiceSupported(false); return; }
    setVoiceSupported(true);
    // Store the constructor so we can create a fresh instance each time
    recognitionRef.current = null;
    return () => { recognitionRef.current?.stop(); recognitionRef.current = null; };
  }, []);

  // ── Search effect — local instant + debounced remote ─────────────────────
  useEffect(() => {
    const q = query.trim();
    _lastQuery = query;
    setFilter('all');
    setPage(1);
    setTotalRemote(0);
    if (!q) {
      setResults([]); setSearched(false); setLoading(false); setCollections(null);
      return;
    }

    // Artists / albums / playlists for this query (debounced with the song search)
    let collCancelled = false;
    const collTimer = setTimeout(() => {
      searchCollections(q).then(c => { if (!collCancelled) setCollections(c); });
      searchSongsPage(q, 1, PAGE_SIZE).then(r => { if (!collCancelled) setTotalRemote(r.total); });
    }, 300);

    if (abortRef.current) { abortRef.current(); abortRef.current = null; }

    const localResults = localSearch(q, 20);
    if (localResults.length > 0) { setResults(localResults); setSearched(true); }

    const cached = _searchCache.get(q);
    if (cached && cached.length > 0) {
      setResults(cached); setSearched(true); setLoading(false);
      if (!localResults.length || cached.length !== localResults.length) {
        searchSongs(q, 30).then(remote => {
          const remoteIds = new Set(remote.map(s => s.id));
          const merged = [...remote, ...localResults.filter(s => !remoteIds.has(s.id))];
          const next = deduplicateSongs(merged.length > 0 ? merged : localResults);
          _searchCache.set(q, next); setCachedSearch(q, next); setResults(next);
        }).catch(() => {});
      }
      return () => { collCancelled = true; clearTimeout(collTimer); };
    }

    if (!localResults.length) setLoading(true);

    let cancelled = false;
    getCachedSearch(q).then(idbCached => {
      if (cancelled || !idbCached) return;
      _searchCache.set(q, idbCached);
      setResults(idbCached); setSearched(true); setLoading(false);
      searchSongs(q, 30).then(remote => {
        const remoteIds = new Set(remote.map(s => s.id));
        const local = localSearch(q, 20);
        const merged = [...remote, ...local.filter(s => !remoteIds.has(s.id))];
        const next = deduplicateSongs(merged.length > 0 ? merged : local);
        _searchCache.set(q, next); setCachedSearch(q, next); setResults(next);
      }).catch(() => {});
    });

    debounceRef.current = setTimeout(async () => {
      if (cancelled) return;
      try {
        const [remote, local2] = await Promise.all([
          searchSongs(q, 30),
          Promise.resolve(localSearch(q, 20)),
        ]);
        let merged = remote;
        if (remote.length < 5) {
          const remoteIds = new Set(remote.map(s => s.id));
          merged = [...remote, ...local2.filter(s => !remoteIds.has(s.id))];
        }
        const next = deduplicateSongs(merged.length > 0 ? merged : local2);
        _searchCache.set(q, next); setCachedSearch(q, next); setResults(next);
      } catch {
        setResults(deduplicateSongs(localSearch(q, 20)));
      } finally {
        setSearched(true); setLoading(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      collCancelled = true;
      clearTimeout(collTimer);
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // ── Load more: next page of the full JioSaavn catalog ─────────────────────
  const loadMore = useCallback(async () => {
    const q = query.trim();
    if (!q || loadingMore) return;
    setLoadingMore(true);
    const next = page + 1;
    const r = await searchSongsPage(q, next, PAGE_SIZE);
    setLoadingMore(false);
    if (query.trim() !== q) return;
    setPage(next);
    if (r.total) setTotalRemote(r.total);
    if (!r.songs.length) { setTotalRemote(0); return; }
    setResults(prev => deduplicateSongs([...prev, ...r.songs]));
  }, [query, page, loadingMore]);

  const hasMore = totalRemote > page * PAGE_SIZE;

  // ── Input handlers ────────────────────────────────────────────────────────

  // Show last 5 recent searches only when input is empty and focused
  const handleInputFocus = useCallback(() => {
    if (!query.trim()) {
      const r = getRecentSearches();
      setRecents(r.slice(0, 5));
      setShowRecents(false); // recent searches are shown as chips on the page now
      setActiveRecentIdx(-1);
    }
  }, [query]);

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setQuery(value);
    if (value.trim().length > 0) setShowRecents(false);
  }, []);

  const selectRecent = useCallback((text: string) => {
    setQuery(text);
    setShowRecents(false);
    setActiveRecentIdx(-1);
    saveRecentSearch(text);
    inputRef.current?.blur();
  }, []);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && query.trim()) {
      saveRecentSearch(query.trim());
      setRecentList(getRecentSearches());
      inputRef.current?.blur();
      return;
    }
    if (!showRecents || recents.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveRecentIdx(prev => (prev + 1) % recents.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveRecentIdx(prev => (prev - 1 + recents.length) % recents.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeRecentIdx >= 0 && activeRecentIdx < recents.length) {
        selectRecent(recents[activeRecentIdx]);
      }
    } else if (e.key === 'Escape') {
      setShowRecents(false);
      setActiveRecentIdx(-1);
    }
  }, [showRecents, recents, activeRecentIdx, selectRecent, query]);

  // Close recents when clicking outside
  useEffect(() => {
    const handle = (e: MouseEvent) => {
      if (
        recentsRef.current && !recentsRef.current.contains(e.target as Node) &&
        inputRef.current && !inputRef.current.contains(e.target as Node)
      ) {
        setShowRecents(false);
      }
    };
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, []);

  const playSong = useCallback((s: Song) => {
    if (current?.id === s.id) togglePlay();
    else playSongs(results.length > 0 ? results : [s], s.id);
    // remember what the user searched for when they play a result
    if (query.trim()) { saveRecentSearch(query.trim()); setRecentList(getRecentSearches()); }
  }, [current, togglePlay, playSongs, results]);

  const toggleVoiceSearch = useCallback(() => {
    if (voiceListening) {
      // Stop whatever is currently listening
      try { recognitionRef.current?.stop(); } catch { /* ignore */ }
      recognitionRef.current = null;
      setVoiceListening(false);
      setInterimTranscript('');
      return;
    }

    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setVoiceError('Voice search is not supported in this browser.');
      return;
    }

    // Always create a fresh instance to avoid InvalidStateError on reuse
    const rec = new Ctor();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = 'en-IN';

    rec.onresult = (event: { results: ArrayLike<ArrayLike<{ transcript: string; confidence: number }> & { isFinal: boolean }> }) => {
      let interim = '', final = '';
      for (let i = event.results.length - 1; i >= 0; i--) {
        const t = event.results[i][0]?.transcript ?? '';
        if (event.results[i].isFinal) final = t; else interim = t;
      }
      setInterimTranscript(interim);
      if (final) {
        setVoiceError(null);
        setQuery(final);
        try { rec.stop(); } catch { /* ignore */ }
        recognitionRef.current = null;
        setVoiceListening(false);
        setInterimTranscript('');
      }
    };

    rec.onerror = (ev: { error: string }) => {
      recognitionRef.current = null;
      setVoiceListening(false);
      setInterimTranscript('');
      if (ev.error === 'not-allowed' || ev.error === 'permission-denied') {
        setVoiceError('Microphone access was denied. Please allow microphone permission and try again.');
      } else if (ev.error === 'no-speech') {
        setVoiceError('No speech detected. Please try again.');
      } else if (ev.error === 'network') {
        setVoiceError('Network error. Please check your connection and try again.');
      } else {
        setVoiceError('Voice search could not be completed. Please try again.');
      }
    };

    rec.onend = () => {
      // Only clear listening state if this instance is still the active one
      if (recognitionRef.current === rec) {
        recognitionRef.current = null;
        setVoiceListening(false);
        setInterimTranscript('');
      }
    };

    recognitionRef.current = rec;
    setVoiceError(null);
    setInterimTranscript('');
    setVoiceListening(true);
    if (current && isPlaying) togglePlay();

    try {
      rec.start();
    } catch {
      recognitionRef.current = null;
      setVoiceListening(false);
      setVoiceError('Voice search could not be started. Please try again.');
    }
  }, [voiceListening, current, isPlaying, togglePlay]);

  const playGenre = useCallback(async (g: typeof GENRES[0]) => {
    const cached = _searchCache.get('genre:' + g.query);
    if (cached) { playSongs(cached, cached[0].id); return; }
    const list = deduplicateSongs(await getArtistSongs(g.query, 10));
    if (list.length) { _searchCache.set('genre:' + g.query, list); playSongs(list, list[0].id); }
  }, [playSongs]);

  const clearQuery = useCallback(() => {
    setQuery('');
    setShowRecents(false);
    setActiveRecentIdx(-1);
    inputRef.current?.focus();
  }, []);

  const resultRows = useMemo(() =>
    results.map((s, i) => (
      <SongRow key={s.id} song={s} index={i}
        isCurrent={current?.id === s.id}
        isPlaying={isPlaying && current?.id === s.id}
        onPlay={() => playSong(s)} />
    )),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [results, current?.id, isPlaying]);



  const showResults  = searched && !loading && results.length > 0;
  const showEmpty    = searched && !loading && results.length === 0;
  const q = query.trim();

  // Best single match: an artist whose name matches the query, else the first song
  const topArtist = collections?.artists.find(a => {
    const n = a.name.toLowerCase();
    const t = q.toLowerCase();
    return n === t || (t.length >= 3 && n.startsWith(t));
  });
  const topSong = results[0];
  const counts = {
    songs: results.length,
    artists: collections?.artists.length ?? 0,
    albums: collections?.albums.length ?? 0,
    playlists: collections?.playlists.length ?? 0,
  };

  return (
    <div className="animate-fade-in space-y-6 px-3 pb-12 sm:space-y-8 sm:px-5 lg:px-8">

      {/* ── Search input ── */}
      <div className="relative">
        <SearchIcon size={20} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300 sm:left-5" />
        <input
          ref={inputRef}
          autoFocus
          value={query}
          onChange={handleInputChange}
          onFocus={handleInputFocus}
          onKeyDown={handleKeyDown}
          placeholder={voiceListening ? 'Listening...' : 'What do you want to listen to?'}
          className="h-12 w-full rounded-full border border-white/10 bg-white/[0.07]
            pl-12 pr-24 text-[15px] font-medium text-ink-50 placeholder:text-ink-400
            outline-none transition-all
            focus:border-brand-400/50 focus:bg-white/[0.09] focus:ring-4 focus:ring-brand-400/10
            sm:h-14 sm:pl-14 sm:pr-28 sm:text-base"
        />
        <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1 sm:right-3.5">
          {voiceListening ? (
            <button onClick={toggleVoiceSearch} aria-label="Stop voice search"
              className="rounded-full bg-red-500/15 p-2 text-red-300 transition-colors hover:bg-red-500/25">
              <MicOff size={16} />
            </button>
          ) : (
            <button onClick={toggleVoiceSearch} aria-label="Voice search"
              disabled={!voiceSupported}
              className={`rounded-full p-2 transition-colors ${voiceSupported ? 'text-ink-300 hover:text-ink-50' : 'cursor-not-allowed text-ink-500'}`}>
              <Mic size={16} />
            </button>
          )}
          {loading
            ? <Loader2 size={17} className="animate-spin text-brand-400" />
            : query
              ? <button onClick={clearQuery} aria-label="Clear"
                  className="rounded-full p-1 text-ink-300 hover:text-ink-50">
                  <X size={17} />
                </button>
              : null}
        </div>

        {/* ── Recent searches dropdown — fixed so it always floats above all content ── */}
        {showRecents && recents.length > 0 && (
          <div
            ref={recentsRef}
            style={{ top: dropdownPos.top, left: dropdownPos.left, width: dropdownPos.width }}
            className="fixed z-[999] overflow-hidden rounded-2xl
              border border-white/10 bg-ink-900 shadow-2xl"
          >
            <p className="px-4 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-widest text-ink-500">
              Recent searches
            </p>
            {recents.map((text, i) => (
              <RecentItem
                key={text}
                text={text}
                active={i === activeRecentIdx}
                onSelect={() => selectRecent(text)}
              />
            ))}
          </div>
        )}
      </div>

      {voiceError && (
        <div className="flex items-start gap-3 rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3">
          <MicOff size={15} className="mt-0.5 shrink-0 text-red-400" />
          <p className="flex-1 text-sm text-red-300">{voiceError}</p>
          <button
            onClick={() => setVoiceError(null)}
            aria-label="Dismiss error"
            className="shrink-0 rounded-full p-0.5 text-red-400 transition-colors hover:text-red-200"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* ── Voice listening modal ── */}
      {voiceListening && (
        <Portal>
        <div onClick={toggleVoiceSearch}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
          <div onClick={e => e.stopPropagation()}
            className="flex w-[88%] max-w-sm flex-col items-center gap-6 rounded-3xl
              border border-brand-400/20 bg-gradient-to-b from-brand-500/10 to-ink-900/50
              p-6 sm:p-8 shadow-2xl">
            <div className="flex items-end justify-center gap-1 h-16">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="w-1 rounded-full bg-gradient-to-t from-brand-400 to-brand-300"
                  style={{ height: `${20 + Math.sin(i * 0.5) * 20}px`, animation: `wave-motion 0.8s ease-in-out ${i * 0.05}s infinite` }} />
              ))}
            </div>
            <div className="text-center">
              <p className="font-display text-2xl font-bold text-ink-50">Listening…</p>
              <p className="mt-2 text-sm text-ink-300">Speak a song or artist name</p>
            </div>
            {interimTranscript && (
              <div className="w-full rounded-2xl border border-brand-400/30 bg-white/[0.03] p-4 backdrop-blur-xl">
                <p className="text-sm text-brand-200">{interimTranscript}</p>
              </div>
            )}
            <button onClick={toggleVoiceSearch}
              className="mt-4 w-full rounded-xl bg-brand-400 py-2.5 text-sm font-semibold text-ink-950 transition-all hover:scale-105 active:scale-95">
              Stop Listening
            </button>
          </div>
        </div>
        </Portal>
      )}

      {/* ── Browse (no query) ── */}
      {!q && (
        <>
          {recentList.length > 0 && (
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-ink-50 sm:text-lg">Recent searches</h2>
                <button onClick={() => { localStorage.removeItem(RECENT_KEY); setRecentList([]); }}
                  className="text-xs font-semibold text-ink-400 hover:text-ink-100">Clear all</button>
              </div>
              <div className="flex flex-wrap gap-2">
                {recentList.map(r => (
                  <span key={r} className="group flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.05] pl-3.5 pr-1.5 transition hover:bg-white/[0.09]">
                    <button onClick={() => setQuery(r)} className="flex items-center gap-1.5 py-2 text-sm text-ink-100">
                      <Clock size={13} className="text-ink-400" /> {r}
                    </button>
                    <button onClick={() => { removeRecentSearch(r); setRecentList(getRecentSearches()); }} aria-label={`Remove ${r}`}
                      className="grid h-6 w-6 place-items-center rounded-full text-ink-400 hover:bg-white/10 hover:text-ink-50">
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            </section>
          )}

          <section>
            <h2 className="mb-3 font-display text-base font-bold text-ink-50 sm:text-lg">Browse all</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {GENRES.map(g => (
                <button key={g.label} onClick={() => playGenre(g)}
                  className="group relative h-24 overflow-hidden rounded-2xl p-3.5 text-left shadow-card transition-transform duration-200 hover:scale-[1.02] active:scale-[0.98] sm:h-28 sm:p-4"
                  style={{ background: `linear-gradient(140deg, hsl(${g.hue} 60% 38%), hsl(${(g.hue + 45) % 360} 55% 18%))` }}>
                  <span className="relative block max-w-[75%] font-display text-[15px] font-bold leading-tight text-white sm:text-lg">{g.label}</span>
                  <span aria-hidden className="pointer-events-none absolute -bottom-2 -right-1 rotate-[18deg] select-none text-5xl leading-none transition-transform duration-300 group-hover:rotate-0 group-hover:scale-110 sm:text-6xl">{g.icon}</span>
                </button>
              ))}
            </div>
          </section>

          <section>
            <div className="mb-3 flex items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-ink-50 sm:text-lg">Trending now</h2>
                <p className="text-xs text-ink-400">Top songs on JioSaavn today</p>
              </div>
              {browseAll.length > 0 && (
                <button onClick={() => playSongs(browseAll, browseAll[0].id)}
                  className="flex shrink-0 items-center gap-1.5 rounded-full bg-brand-400 px-4 py-2 text-sm font-bold text-ink-950 shadow-glow transition hover:scale-105 active:scale-95">
                  <Play size={14} className="translate-x-[1px] fill-ink-950" /> Play all
                </button>
              )}
            </div>
            <div className="no-scrollbar -mx-3 mb-3 flex gap-2 overflow-x-auto px-3 sm:mx-0 sm:px-0">
              {TREND_LANGS.map(([id, label]) => (
                <button key={id} onClick={() => setTrendLang(id)}
                  className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition active:scale-95 ${
                    trendLang === id ? 'bg-ink-50 text-ink-950' : 'bg-white/[0.07] text-ink-200 hover:bg-white/[0.12]'}`}>
                  {label}
                </button>
              ))}
            </div>
            {browseLoading ? (
              <SkeletonRows count={8} />
            ) : browseAll.length > 0 ? (
              <>
                <ol className="grid grid-cols-1 gap-x-6 gap-y-0.5 lg:grid-cols-2">
                  {(showAllTrending ? browseAll : browseAll.slice(0, 10)).map((s, i) => {
                    const isCur = current?.id === s.id;
                    return (
                      <li key={s.id} className="min-w-0">
                        <div role="button" tabIndex={0}
                          onClick={() => (isCur ? togglePlay() : playSongs(browseAll, s.id))}
                          onKeyDown={(e) => { if (e.key === 'Enter') playSongs(browseAll, s.id); }}
                          className={`group flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-white/[0.05] ${isCur ? 'bg-brand-500/10' : ''}`}>
                          <span className={`w-7 shrink-0 text-center font-display text-lg font-bold tabular-nums ${
                            i < 3 ? 'text-brand-300' : 'text-ink-500'}`}>{i + 1}</span>
                          <div className="relative shrink-0">
                            <Artwork title={s.title} hue={s.hue} hue2={s.hue2} imageUrl={s.imageUrl} className="h-12 w-12" rounded="rounded-lg" />
                            <div className={`absolute inset-0 grid place-items-center rounded-lg bg-black/45 transition-opacity ${isCur && isPlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                              {isCur && isPlaying
                                ? <span className="flex h-4 items-end gap-[2px]">{[0.6, 1, 0.4].map((h, j) => <span key={j} className="w-[2px] animate-bar-rise rounded-full bg-white" style={{ height: `${h * 100}%`, animationDelay: `${j * 0.15}s` }} />)}</span>
                                : <Play size={16} className="fill-white text-white" />}
                            </div>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className={`truncate text-sm font-semibold ${isCur ? 'text-brand-400' : 'text-ink-50'}`}>{s.title}</p>
                            <p className="truncate text-xs text-ink-400">{s.artist}</p>
                          </div>
                          <span className="hidden text-xs tabular-nums text-ink-500 sm:block">{formatTime(s.duration)}</span>
                          <SongMoreButton song={s} />
                        </div>
                      </li>
                    );
                  })}
                </ol>
                {browseAll.length > 10 && (
                  <div className="mt-3 flex justify-center">
                    <button onClick={() => setShowAllTrending(v => !v)}
                      className="rounded-full border border-white/10 bg-white/[0.04] px-5 py-2 text-sm font-semibold text-ink-100 transition hover:bg-white/[0.08]">
                      {showAllTrending ? 'Show less' : `Show all ${browseAll.length}`}
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <Music2 size={26} className="mb-2 text-ink-600" />
                <p className="text-sm text-ink-500">Couldn't load the chart right now.</p>
              </div>
            )}
          </section>
        </>
      )}

      {/* ── Filter chips ── */}
      {q && (showResults || collections) && (
        <div className="no-scrollbar -mx-3 flex gap-2 overflow-x-auto px-3 sm:mx-0 sm:px-0">
          {(['all', 'songs', 'artists', 'albums', 'playlists'] as const).map(f => {
            const n = f === 'all' ? 0 : counts[f];
            if (f !== 'all' && n === 0) return null;
            return (
              <button key={f} onClick={() => setFilter(f)}
                className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold capitalize transition active:scale-95 ${
                  filter === f ? 'bg-ink-50 text-ink-950' : 'bg-white/[0.07] text-ink-200 hover:bg-white/[0.12]'}`}>
                {f}
              </button>
            );
          })}
        </div>
      )}

      {/* ── Loading skeleton ── */}
      {loading && (
        <section>
          <div className="mb-3 h-5 w-24 animate-pulse rounded-lg bg-ink-800" />
          <SkeletonRows count={6} />
        </section>
      )}

      {/* ── Empty state ── */}
      {showEmpty && (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-full border border-white/5 bg-white/[0.03] text-ink-500">
            <SearchIcon size={24} />
          </div>
          <p className="mt-4 text-base font-semibold text-ink-200">No results for "{query}"</p>
          <p className="mt-1 text-xs text-ink-500">Check the spelling, or try an artist or album name.</p>
        </div>
      )}

      {/* ── ALL: top result + top songs ── */}
      {showResults && filter === 'all' && (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="min-w-0">
            <h2 className="mb-3 font-display text-base font-bold text-ink-50 sm:text-lg">Top result</h2>
            {topArtist ? (
              <button onClick={() => navigate({ name: 'collection', kind: 'artist', id: topArtist.id, title: topArtist.name })}
                className="group relative flex w-full flex-col items-start gap-4 rounded-2xl bg-white/[0.05] p-5 text-left transition hover:bg-white/[0.09]">
                <div className="h-24 w-24 overflow-hidden rounded-full shadow-xl sm:h-28 sm:w-28">
                  {topArtist.imageUrl
                    ? <img src={topArtist.imageUrl} alt="" className="h-full w-full object-cover" />
                    : <div className="grid h-full w-full place-items-center bg-white/10 font-display text-3xl font-bold text-white">{topArtist.name[0]}</div>}
                </div>
                <div className="min-w-0">
                  <p className="truncate font-display text-2xl font-bold text-white sm:text-3xl">{topArtist.name}</p>
                  <span className="mt-2 inline-block rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold text-ink-100">Artist</span>
                </div>
                <span className="absolute bottom-5 right-5 grid h-12 w-12 place-items-center rounded-full bg-brand-400 text-ink-950 shadow-glow transition group-hover:scale-105">
                  <ChevronRight size={22} />
                </span>
              </button>
            ) : topSong && (
              <div role="button" tabIndex={0} onClick={() => playSong(topSong)} onKeyDown={(e) => { if (e.key === 'Enter') playSong(topSong); }}
                className="group relative flex w-full cursor-pointer flex-col items-start gap-4 rounded-2xl bg-white/[0.05] p-5 text-left transition hover:bg-white/[0.09]">
                <Artwork title={topSong.title} hue={topSong.hue} hue2={topSong.hue2} imageUrl={topSong.imageUrl} className="h-24 w-24 shadow-xl sm:h-28 sm:w-28" rounded="rounded-xl" hiRes />
                <div className="min-w-0 max-w-full pr-14">
                  <p className={`truncate font-display text-2xl font-bold sm:text-3xl ${current?.id === topSong.id ? 'text-brand-400' : 'text-white'}`}>{topSong.title}</p>
                  <p className="mt-1 truncate text-sm text-ink-300"><span className="mr-2 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-semibold text-ink-100">Song</span>{topSong.artist}</p>
                </div>
                <span className="absolute bottom-5 right-5 grid h-12 w-12 place-items-center rounded-full bg-brand-400 text-ink-950 shadow-glow transition group-hover:scale-105">
                  <Play size={20} className="translate-x-[1px] fill-ink-950" />
                </span>
              </div>
            )}
          </div>
          <div className="min-w-0">
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="font-display text-base font-bold text-ink-50 sm:text-lg">Songs</h2>
              <button onClick={() => setFilter('songs')} className="text-xs font-semibold text-ink-400 hover:text-ink-100">
                {totalRemote > results.length ? `See all ${totalRemote.toLocaleString()}` : 'See all'}
              </button>
            </div>
            <div className="space-y-0.5">{resultRows.slice(topArtist ? 0 : 1, topArtist ? 4 : 5)}</div>
          </div>
        </section>
      )}

      {filter === 'all' && q && collections && (
        <>
          <CollectionShelf title="Artists" items={collections.artists} />
          <CollectionShelf title="Albums" items={collections.albums} />
          <CollectionShelf title="Playlists" items={collections.playlists} />
        </>
      )}

      {/* ── Songs (all / songs filter) ── */}
      {showResults && (filter === 'songs' || (filter === 'all' && resultRows.length > 5)) && (
        <section>
          <div className="mb-2 flex items-baseline gap-2">
            <h2 className="font-display text-base font-bold text-ink-50 sm:text-lg">{filter === 'songs' ? 'Songs' : 'More songs'}</h2>
            <span className="text-xs text-ink-500">
              {totalRemote > results.length ? `${results.length} of ${totalRemote.toLocaleString()}` : `${results.length} songs`}
            </span>
          </div>
          <div className="space-y-0.5">{filter === 'songs' ? resultRows : resultRows.slice(5)}</div>
          {hasMore && (
            <div className="flex justify-center py-5">
              <button onClick={loadMore} disabled={loadingMore}
                className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-5 py-2.5 text-sm font-semibold text-ink-100 transition hover:bg-white/[0.08] disabled:opacity-60">
                {loadingMore && <Loader2 size={15} className="animate-spin" />}
                {loadingMore ? 'Loading…' : 'Load more songs'}
              </button>
            </div>
          )}
        </section>
      )}

      {/* ── Artists / albums / playlists filters: full grids ── */}
      {q && collections && (filter === 'artists' || filter === 'albums' || filter === 'playlists') && (
        <section className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
          {collections[filter].map(item => <CollectionCard key={`${item.type}:${item.id}`} item={item} fluid />)}
        </section>
      )}
    </div>
  );
});

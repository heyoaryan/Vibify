/**
 * history.ts — Recently played & listening-time tracker
 *
 * Local-first: everything is written to localStorage instantly so it works
 * offline and survives page reloads with zero latency.
 *
 * Server sync: when a user is signed in, plays and listening time are also
 * sent to Vibify's backend (/api/data → Neon tables play_history, listen_stats).
 *
 * Public API
 * ──────────
 *   recordPlay(song)          call when a new song starts playing
 *   addListenSeconds(n)       call every N seconds while a song is playing
 *   getRecentlyPlayed()       → RecentPlay[] (up to MAX_RECENT items)
 *   getTotalListenSeconds()   → number
 *   useRecentlyPlayed()       React hook — live list
 *   useListenStats()          React hook — { totalSeconds, hours, minutes }
 */

import { useEffect, useState } from 'react';
import type { Song } from './types';
import { getCurrentUser, onAuthChange } from './auth';
import { api } from './api';

// ─── Types ────────────────────────────────────────────────────────────────────

export type RecentPlay = {
  songId: string;
  title: string;
  artist: string;
  imageUrl?: string;
  hue: number;
  playedAt: number; // unix ms
};

export type ListenStats = {
  totalSeconds: number;
  hours: number;
  minutes: number;
};

// ─── Storage keys ─────────────────────────────────────────────────────────────

const HISTORY_KEY = 'vibify-play-history';
const LISTEN_KEY = 'vibify-listen-seconds';
const MAX_RECENT = 30; // keep the last 30 plays locally

// ─── Local storage helpers ────────────────────────────────────────────────────

function loadHistory(): RecentPlay[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? (JSON.parse(raw) as RecentPlay[]) : [];
  } catch {
    return [];
  }
}

function saveHistory(list: RecentPlay[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  } catch { /* quota */ }
}

function loadListenSeconds(): number {
  try {
    return Number(localStorage.getItem(LISTEN_KEY)) || 0;
  } catch {
    return 0;
  }
}

function saveListenSeconds(n: number) {
  try {
    localStorage.setItem(LISTEN_KEY, String(Math.floor(n)));
  } catch { /* quota */ }
}

// ─── In-memory state ──────────────────────────────────────────────────────────

let _history: RecentPlay[] = loadHistory();
let _listenSeconds: number = loadListenSeconds();
const _historyListeners = new Set<() => void>();
const _statsListeners = new Set<() => void>();

function notifyHistory() {
  _historyListeners.forEach((fn) => fn());
}

function notifyStats() {
  _statsListeners.forEach((fn) => fn());
}

// ─── Server fetch (on login) ──────────────────────────────────────────────────

type HistoryRow = { song_id: string; title: string; artist: string; image_url: string | null; hue: number | null; played_at: string };

/** Fetch this account's history + listening time and merge with this device. */
export async function loadHistoryFromServer(): Promise<void> {
  const user = getCurrentUser();
  if (user.isGuest) return;

  try {
    const [{ history }, { totalSeconds }] = await Promise.all([
      api<{ history: HistoryRow[] }>('data', { query: { action: 'history' } }),
      api<{ totalSeconds: number }>('data', { query: { action: 'stats' } }),
    ]);

    const remote: RecentPlay[] = history.map((row) => ({
      songId: row.song_id,
      title: row.title,
      artist: row.artist,
      imageUrl: row.image_url ?? undefined,
      hue: row.hue ?? 200,
      playedAt: new Date(row.played_at).getTime(),
    }));

    const merged = new Map<string, RecentPlay>();
    for (const play of [...remote, ..._history]) {
      const existing = merged.get(play.songId);
      if (!existing || play.playedAt > existing.playedAt) merged.set(play.songId, play);
    }
    _history = Array.from(merged.values()).sort((a, b) => b.playedAt - a.playedAt).slice(0, MAX_RECENT);
    saveHistory(_history);
    notifyHistory();

    if (totalSeconds > _listenSeconds) {
      _listenSeconds = totalSeconds;
      saveListenSeconds(_listenSeconds);
      notifyStats();
    } else if (_listenSeconds > totalSeconds) {
      syncListenSeconds(_listenSeconds);
    }
  } catch {
    // Offline — local data is the source of truth
  }
}

/** @deprecated kept for old imports */
export const loadHistoryFromSupabase = loadHistoryFromServer;

// ─── Server sync (fire-and-forget) ───────────────────────────────────────────

function syncPlay(play: RecentPlay) {
  if (getCurrentUser().isGuest) return;
  api('data', { body: { action: 'play', play } }).catch(() => {});
}

function syncListenSeconds(total: number, keepalive = false) {
  if (getCurrentUser().isGuest) return;
  api('data', { body: { action: 'listen', totalSeconds: Math.floor(total) }, keepalive }).catch(() => {});
}

// Throttle listen-seconds sync: at most once a minute while playing
let _lastListenSync = 0;
let _unsyncedListen = false;
function scheduleSyncListenSeconds() {
  _unsyncedListen = true;
  if (Date.now() - _lastListenSync < 60_000) return;
  _lastListenSync = Date.now();
  _unsyncedListen = false;
  syncListenSeconds(_listenSeconds);
}

// ─── Public write API ─────────────────────────────────────────────────────────

/**
 * Call this when a new song starts playing.
 * Prepends the song to the recent-plays list (deduped: same song moved to top).
 */
export function recordPlay(song: Song) {
  const play: RecentPlay = {
    songId: song.id,
    title: song.title,
    artist: song.artist,
    imageUrl: song.imageUrl,
    hue: song.hue,
    playedAt: Date.now(),
  };

  // Remove any prior entry for this song, then prepend
  _history = [play, ..._history.filter((p) => p.songId !== song.id)].slice(0, MAX_RECENT);
  saveHistory(_history);
  notifyHistory();

  // Async server sync — doesn't block playback
  syncPlay(play);
}

/**
 * Accumulate listening time (call once per second while audio is playing).
 * Batches localStorage writes — only persists every 30 seconds to reduce I/O.
 * Stats listeners are only notified when the visible value (minutes) changes,
 * not on every single second tick.
 */
let _unsavedSeconds = 0;
let _lastNotifiedMinutes = -1; // track what minute count was last broadcast
export function addListenSeconds(n: number) {
  _listenSeconds += n;
  _unsavedSeconds += n;

  // Flush to localStorage every 30 accumulated seconds
  if (_unsavedSeconds >= 30) {
    saveListenSeconds(_listenSeconds);
    _unsavedSeconds = 0;
  }

  // Only wake up stat-subscribers when the displayed minute value changes
  // (i.e. every ~60 seconds) instead of every single second.
  const currentMinutes = Math.floor(_listenSeconds / 60);
  if (currentMinutes !== _lastNotifiedMinutes) {
    _lastNotifiedMinutes = currentMinutes;
    notifyStats();
  }

  scheduleSyncListenSeconds();
}

/** Force-flush any unsaved seconds (call on page unload / song change) */
export function flushListenSeconds() {
  if (_unsavedSeconds > 0) {
    saveListenSeconds(_listenSeconds);
    _unsavedSeconds = 0;
  }
  if (_unsyncedListen) {
    _unsyncedListen = false;
    _lastListenSync = Date.now();
    syncListenSeconds(_listenSeconds, true);
  }
}

// ─── Public read API ──────────────────────────────────────────────────────────

export function getRecentlyPlayed(): RecentPlay[] {
  return _history;
}

export function getTotalListenSeconds(): number {
  return _listenSeconds;
}

export function getListenStats(): ListenStats {
  const total = _listenSeconds;
  return {
    totalSeconds: total,
    hours: Math.floor(total / 3600),
    minutes: Math.floor((total % 3600) / 60),
  };
}

// ─── React hooks ─────────────────────────────────────────────────────────────

export function useRecentlyPlayed(): RecentPlay[] {
  const [list, setList] = useState<RecentPlay[]>(() => getRecentlyPlayed());

  useEffect(() => {
    // Sync on mount in case state resolved after render
    setList(getRecentlyPlayed());
    const fn = () => setList([...getRecentlyPlayed()]);
    _historyListeners.add(fn);

    return () => { _historyListeners.delete(fn); };
  }, []);

  return list;
}

export function useListenStats(): ListenStats {
  const [stats, setStats] = useState<ListenStats>(() => getListenStats());

  useEffect(() => {
    setStats(getListenStats());
    const fn = () => setStats(getListenStats());
    _statsListeners.add(fn);
    return () => { _statsListeners.delete(fn); };
  }, []);

  return stats;
}

// ─── Sign-out: forget this account's data on the device ─────────────────────
onAuthChange((signedIn) => {
  if (!signedIn) {
    _history = [];
    _listenSeconds = 0;
    saveHistory(_history);
    saveListenSeconds(0);
    notifyHistory();
    notifyStats();
  }
});

// ─── Cross-tab sync ───────────────────────────────────────────────────────────
// If the user has multiple tabs open, keep history and stats in sync.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === HISTORY_KEY) {
      _history = loadHistory();
      notifyHistory();
    }
    if (e.key === LISTEN_KEY) {
      _listenSeconds = loadListenSeconds();
      notifyStats();
    }
  });

  // Flush on tab close / navigate away
  window.addEventListener('beforeunload', flushListenSeconds);
  window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushListenSeconds();
  });
}

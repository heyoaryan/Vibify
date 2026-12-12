/**
 * Liked Songs — local-first with cross-device sync through Vibify's backend
 * (Neon Postgres via /api/data).
 *
 * Local writes happen instantly (localStorage + in-memory); server writes are
 * fire-and-forget and never block the UI. On sign-in, loadLikesFromServer()
 * merges the account's liked list with the local one.
 */

import { useEffect, useState } from 'react';
import type { Song } from './types';
import { getCurrentUser, onAuthChange } from './auth';
import { api } from './api';

const STORAGE_KEY = 'vibify_liked_songs_v1';

// ── In-memory store ──────────────────────────────────────────────────────────

function load(): Song[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Song[]) : [];
  } catch {
    return [];
  }
}

function save(songs: Song[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(songs));
  } catch { /* quota exceeded — ignore */ }
}

let _liked: Song[] = load();
const _listeners = new Set<() => void>();

function notify() {
  _listeners.forEach(fn => fn());
}

// ── Server sync ──────────────────────────────────────────────────────────────

type LikeRow = {
  song_id: string; title: string; artist: string; album: string | null; year: number | null;
  duration: number | null; hue: number | null; hue2: number | null; src: string | null;
  genre: string | null; image_url: string | null; provider: string | null;
};

/**
 * Fetch this user's liked songs and merge with the local list.
 * Songs liked on this device while offline are pushed up to the server.
 */
export async function loadLikesFromServer(): Promise<void> {
  const user = getCurrentUser();
  if (user.isGuest) return;

  try {
    const { likes } = await api<{ likes: LikeRow[] }>('data', { query: { action: 'likes' } });
    const remote: Song[] = likes.map(row => ({
      id:       row.song_id,
      title:    row.title,
      artist:   row.artist,
      album:    row.album ?? '',
      year:     row.year ?? 0,
      duration: row.duration ?? 0,
      hue:      row.hue ?? 200,
      hue2:     row.hue2 ?? 220,
      src:      row.src ?? '',
      genre:    row.genre ?? '',
      imageUrl: row.image_url ?? undefined,
      provider: (row.provider as Song['provider']) ?? undefined,
    }));

    const remoteIds = new Set(remote.map(s => s.id));
    const localOnly = _liked.filter(s => !remoteIds.has(s.id));
    localOnly.forEach(s => syncLike(s));

    const seen = new Set<string>();
    const merged: Song[] = [];
    for (const song of [...localOnly, ...remote]) {
      if (!seen.has(song.id)) { seen.add(song.id); merged.push(song); }
    }
    _liked = merged;
    save(_liked);
    notify();
  } catch {
    // Offline — local data stays the source of truth until next sign-in/refresh
  }
}

/** @deprecated kept for old imports */
export const loadLikesFromSupabase = loadLikesFromServer;

function syncLike(song: Song): void {
  if (getCurrentUser().isGuest) return;
  api('data', { body: { action: 'like', song } }).catch(() => {});
}

function syncUnlike(songId: string): void {
  if (getCurrentUser().isGuest) return;
  api('data', { body: { action: 'unlike', songId } }).catch(() => {});
}

// Clear this device's copy when the account signs out / switches
onAuthChange((signedIn) => {
  if (!signedIn) {
    _liked = [];
    save(_liked);
    notify();
  }
});

// ── Public API ───────────────────────────────────────────────────────────────

/** All liked songs, most-recently-liked first */
export function getLikedSongs(): Song[] {
  return _liked;
}

/** Whether a song id is currently liked */
export function isLiked(songId: string): boolean {
  return _liked.some(s => s.id === songId);
}

/** Like a song. No-op if already liked. */
export function likeSong(song: Song): void {
  if (isLiked(song.id)) return;
  _liked = [song, ..._liked];
  save(_liked);
  notify();
  syncLike(song);
}

/** Unlike a song. No-op if not liked. */
export function unlikeSong(songId: string): void {
  if (!isLiked(songId)) return;
  _liked = _liked.filter(s => s.id !== songId);
  save(_liked);
  notify();
  syncUnlike(songId);
}

/** Toggle liked state. Returns the new state. */
export function toggleLike(song: Song): boolean {
  if (isLiked(song.id)) {
    unlikeSong(song.id);
    return false;
  } else {
    likeSong(song);
    return true;
  }
}

/** Subscribe to any change. Returns unsubscribe fn. */
export function onLikesChange(fn: () => void): () => void {
  _listeners.add(fn);
  return () => _listeners.delete(fn);
}

// ── React hook ───────────────────────────────────────────────────────────────

/** Re-renders whenever liked songs change. */
export function useLikes() {
  const [liked, setLiked] = useState<Song[]>(() => getLikedSongs());

  useEffect(() => {
    // Sync across tabs
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        _liked = load();
        setLiked([..._liked]);
      }
    };
    window.addEventListener('storage', onStorage);
    const unsub = onLikesChange(() => setLiked([...getLikedSongs()]));
    return () => {
      window.removeEventListener('storage', onStorage);
      unsub();
    };
  }, []);

  return {
    likedSongs: liked,
    isLiked: (id: string) => liked.some(s => s.id === id),
    toggle: toggleLike,
  };
}

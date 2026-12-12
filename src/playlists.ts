/**
 * User playlists — stored in Neon via /api/data, cached in memory.
 *
 *   usePlaylists()                  → { playlists, loading }
 *   loadPlaylists()                 → refresh list from server
 *   createPlaylist(name, song?)     → Playlist | null
 *   addToPlaylist(id, song)         → boolean (false = already there / failed)
 *   removeFromPlaylist(id, songId)
 *   renamePlaylist(id, name) / deletePlaylist(id)
 *   fetchPlaylist(id)               → { playlist, songs }
 */
import { useEffect, useState } from 'react';
import type { Song } from './types';
import { api } from './api';
import { getCurrentUser, onAuthChange } from './auth';

export type UserPlaylist = {
  id: string;
  name: string;
  description: string;
  count: number;
  covers: string[];
  updated_at: string;
};

let _playlists: UserPlaylist[] = [];
let _loaded = false;
let _loading: Promise<void> | null = null;
const _listeners = new Set<() => void>();
const notify = () => _listeners.forEach(fn => fn());

/** Only the fields a playlist needs to render and play a song. */
function snapshot(s: Song) {
  return {
    id: s.id, title: s.title, artist: s.artist, album: s.album, year: s.year,
    duration: s.duration, hue: s.hue, hue2: s.hue2, src: s.src, genre: s.genre,
    imageUrl: s.imageUrl, provider: s.provider,
  };
}

export function loadPlaylists(): Promise<void> {
  if (getCurrentUser().isGuest) return Promise.resolve();
  if (_loading) return _loading;
  _loading = api<{ playlists: UserPlaylist[] }>('data', { query: { action: 'playlists' } })
    .then(r => { _playlists = r.playlists; _loaded = true; notify(); })
    .catch(() => {})
    .finally(() => { _loading = null; });
  return _loading;
}

export function getPlaylists() { return _playlists; }

export async function createPlaylist(name: string, song?: Song): Promise<UserPlaylist | null> {
  try {
    const r = await api<{ playlist: UserPlaylist }>('data', {
      body: { action: 'playlist-create', name, song: song ? snapshot(song) : undefined },
    });
    await loadPlaylists();
    return _playlists.find(p => p.id === r.playlist.id) ?? { ...r.playlist, count: song ? 1 : 0, covers: song?.imageUrl ? [song.imageUrl] : [] };
  } catch {
    return null;
  }
}

export async function addToPlaylist(id: string, song: Song): Promise<boolean> {
  try {
    const r = await api<{ added: boolean }>('data', { body: { action: 'playlist-add', id, song: snapshot(song) } });
    loadPlaylists();
    return r.added;
  } catch {
    return false;
  }
}

export async function removeFromPlaylist(id: string, songId: string): Promise<void> {
  await api('data', { body: { action: 'playlist-remove', id, songId } }).catch(() => {});
  loadPlaylists();
}

export async function renamePlaylist(id: string, name: string): Promise<void> {
  _playlists = _playlists.map(p => (p.id === id ? { ...p, name } : p));
  notify();
  await api('data', { body: { action: 'playlist-rename', id, name } }).catch(() => {});
}

export async function deletePlaylist(id: string): Promise<void> {
  _playlists = _playlists.filter(p => p.id !== id);
  notify();
  await api('data', { body: { action: 'playlist-delete', id } }).catch(() => {});
}

export async function fetchPlaylist(id: string): Promise<{ playlist: UserPlaylist; songs: Song[] } | null> {
  try {
    return await api<{ playlist: UserPlaylist; songs: Song[] }>('data', { query: { action: 'playlist', id } });
  } catch {
    return null;
  }
}

export function usePlaylists() {
  const [list, setList] = useState(_playlists);
  const [loaded, setLoaded] = useState(_loaded);
  useEffect(() => {
    const fn = () => { setList([..._playlists]); setLoaded(_loaded); };
    _listeners.add(fn);
    if (!_loaded) loadPlaylists();
    return () => { _listeners.delete(fn); };
  }, []);
  return { playlists: list, loading: !loaded };
}

onAuthChange(signedIn => {
  _playlists = [];
  _loaded = false;
  notify();
  if (signedIn) loadPlaylists();
});

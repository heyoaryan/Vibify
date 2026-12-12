/**
 * Listening rooms — everyone in a room hears the same song at the same time.
 *
 * Source of truth is the room row on the server (/api/rooms, Neon). Clients
 * poll it (version-gated, ~1s) and follow it:
 *   • the room's song changes → every member plays it (no restart if already on it)
 *   • is_playing changes      → every member plays / pauses
 *   • the host reports its position every few seconds; listeners extrapolate
 *     with the server clock and only seek when they drift > 2.5s
 * Every user action is ONE atomic update (no racing multi-step writes), and
 * members send a heartbeat so people who close the app drop out of the room.
 */
import { createContext, createElement, useContext, useEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import { api, ApiError } from './api';
import { usePlayer, usePlayback } from './player';
import { useCurrentUser } from './auth';
import { getTrendingSongs } from './saavn';
import type { Song } from './types';

export type RoomStatus = 'waiting' | 'playing';

export type RoomUser = { id: string; name: string; avatar?: string };

export type RoomState = {
  id: string;
  code: string;
  hostId: string;
  members: RoomUser[];
  currentSong: Song | null;
  isPlaying: boolean;
  status: RoomStatus;
  position: number;
  maxMembers: number;
  queue: Song[];
  currentIndex: number;
  lastChangedBy: string | null;
};

export const MAX_MEMBERS = 6;
export const MIN_MEMBERS = 2;
export const AUTO_START_DELAY = 5000;
const HOST_POSITION_EVERY_MS = 5000;
const DRIFT_SEEK_THRESHOLD = 2.5;
const HEARTBEAT_EVERY_MS = 15000;
const POLL_VISIBLE_MS = 1000;
const POLL_HIDDEN_MS = 3000;
const ROOM_KEY = 'vibify-room-id';

// ─── Song <-> JSON ────────────────────────────────────────────────────────────

/* eslint-disable @typescript-eslint/no-explicit-any */
type RoomRow = any;

function jsonToSong(json: any): Song {
  return {
    id: json.id, title: json.title, artist: json.artist, album: json.album || '',
    year: json.year || 0, duration: json.duration || 0, hue: json.hue || 200, hue2: json.hue2 || 200,
    src: json.src || '', genre: json.genre || '', imageUrl: json.imageUrl, provider: json.provider,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

function songToJson(song: Song | null) {
  if (!song) return null;
  const { id, title, artist, album, year, duration, hue, hue2, src, genre, imageUrl, provider } = song;
  return { id, title, artist, album, year, duration, hue, hue2, src, genre, imageUrl, provider };
}

function rowToState(row: RoomRow): RoomState {
  return {
    id: row.id,
    code: row.code,
    hostId: row.host_id,
    members: (row.members ?? []).map((m: RoomUser) => ({ id: m.id, name: m.name, avatar: m.avatar })),
    currentSong: row.current_song ? jsonToSong(row.current_song) : null,
    isPlaying: !!row.is_playing,
    status: row.status,
    position: row.position || 0,
    maxMembers: row.max_members || MAX_MEMBERS,
    queue: (row.queue ?? []).map(jsonToSong),
    currentIndex: row.current_index || 0,
    lastChangedBy: row.last_changed_by || null,
  };
}

/** Where the song should be right now, using the server clock. */
function livePosition(row: RoomRow, receivedAt: number): number {
  const pos = Number(row.position) || 0;
  if (!row.is_playing || row.status !== 'playing') return pos;
  const atServer = Number(row.server_now) - (Number(row.position_at) || Number(row.server_now));
  return Math.max(0, pos + Math.max(0, atServer) + (Date.now() - receivedAt) / 1000);
}

// ─── API ──────────────────────────────────────────────────────────────────────

const roomApi = {
  create: (maxMembers: number, queue: unknown[]) =>
    api<{ room: RoomRow }>('rooms', { body: { action: 'create', maxMembers, queue } }).then(r => r.room),
  join: (code: string) =>
    api<{ room: RoomRow }>('rooms', { body: { action: 'join', code } }).then(r => r.room),
  get: (id: string, since: number) =>
    api<{ room?: RoomRow; unchanged?: boolean }>('rooms', { query: { action: 'get', id, since } }),
  update: (id: string, patch: Record<string, unknown>) =>
    api<{ room: RoomRow }>('rooms', { body: { action: 'update', id, patch } }).then(r => r.room),
  heartbeat: (id: string) =>
    api<{ room: RoomRow }>('rooms', { body: { action: 'heartbeat', id } }).then(r => r.room),
  leave: (id: string) => api('rooms', { body: { action: 'leave', id } }),
};

// ─── Hook ─────────────────────────────────────────────────────────────────────

function useRoomEngine() {
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { togglePlay, seek, playSongs, current, isPlaying: localIsPlaying, clearPlayer } = usePlayer();
  const { position } = usePlayback();
  const user = useCurrentUser();

  const versionRef = useRef(-1);
  const roomRef = useRef<RoomState | null>(null);
  const lastRowRef = useRef<{ row: RoomRow; at: number } | null>(null);
  const positionRef = useRef(position);
  const isPlayingRef = useRef(localIsPlaying);
  const currentRef = useRef(current);
  const userIdRef = useRef(user.id);
  const suppressPlayEchoRef = useRef(false); // set when WE toggled because of the room
  const playerRef = useRef({ togglePlay, seek, playSongs });
  /** Mark the next local play/pause change as caused by the room (expires quickly). */
  const markEcho = () => {
    suppressPlayEchoRef.current = true;
    setTimeout(() => { suppressPlayEchoRef.current = false; }, 1500);
  };

  useEffect(() => { positionRef.current = position; }, [position]);
  useEffect(() => { currentRef.current = current; }, [current]);
  useEffect(() => { userIdRef.current = user.id; }, [user.id]);
  useEffect(() => { isPlayingRef.current = localIsPlaying; }, [localIsPlaying]);
  useEffect(() => { roomRef.current = roomState; }, [roomState]);
  useEffect(() => { playerRef.current = { togglePlay, seek, playSongs }; }, [togglePlay, seek, playSongs]);

  /** Make the local player follow a room row. */
  const follow = useCallback((row: RoomRow, at: number) => {
    const state = rowToState(row);
    if (state.status !== 'playing' || !state.currentSong) return;
    const { playSongs: play, seek: seekTo, togglePlay: toggle } = playerRef.current;
    const target = livePosition(row, at);
    const isHost = state.hostId === userIdRef.current;

    if (currentRef.current?.id !== state.currentSong.id) {
      // Different song → switch to the room's song and jump to the live position
      play(state.queue.length ? state.queue : [state.currentSong], state.currentSong.id);
      if (target > 1.5) setTimeout(() => playerRef.current.seek(livePosition(row, at)), 350);
      if (!state.isPlaying) {
        setTimeout(() => { if (isPlayingRef.current) { markEcho(); playerRef.current.togglePlay(); } }, 450);
      }
      return;
    }
    // Same song → match play / pause
    if (state.isPlaying !== isPlayingRef.current) {
      markEcho();
      toggle();
    }
    // Listeners correct drift against the host's clock
    if (!isHost && state.isPlaying && Math.abs(target - positionRef.current) > DRIFT_SEEK_THRESHOLD) {
      seekTo(target);
    }
  }, []);

  /** Accept a room row from the server (poll, heartbeat or our own write). */
  const applyRow = useCallback((row: RoomRow) => {
    if (!row || typeof row.version !== 'number' || row.version <= versionRef.current) return;
    versionRef.current = row.version;
    const at = Date.now();
    lastRowRef.current = { row, at };
    setRoomState(prev => (prev && prev.id !== row.id ? prev : rowToState(row)));
    follow(row, at);
  }, [follow]);

  const handleGone = useCallback((message: string) => {
    setError(message);
    setRoomState(null);
    versionRef.current = -1;
    lastRowRef.current = null;
    try { sessionStorage.removeItem(ROOM_KEY); } catch { /* ignore */ }
  }, []);

  /** One atomic change to the room. */
  const pushUpdate = useCallback(async (patch: Record<string, unknown>) => {
    const room = roomRef.current;
    if (!room) return;
    try {
      applyRow(await roomApi.update(room.id, { ...patch, last_changed_by: true }));
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) handleGone('This room was closed');
      else setError(err instanceof Error ? err.message : 'Could not update the room');
    }
  }, [applyRow, handleGone]);

  // ── Poll for changes ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!roomState?.id) return;
    const id = roomState.id;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;

    const tick = async () => {
      if (stopped) return;
      try {
        const r = await roomApi.get(id, versionRef.current);
        failures = 0;
        if (r.room) applyRow(r.room);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) { handleGone('You left the room or it was closed'); return; }
        failures++;
      }
      if (stopped) return;
      const base = document.visibilityState === 'visible' ? POLL_VISIBLE_MS : POLL_HIDDEN_MS;
      timer = setTimeout(tick, Math.min(15000, base * (1 + failures)));
    };
    timer = setTimeout(tick, POLL_VISIBLE_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && timer) { clearTimeout(timer); tick(); }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => { stopped = true; if (timer) clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [roomState?.id, applyRow, handleGone]);

  // ── Heartbeat (presence) ───────────────────────────────────────────────────
  useEffect(() => {
    if (!roomState?.id) return;
    const id = roomState.id;
    const beat = () => roomApi.heartbeat(id).then(applyRow).catch(() => {});
    beat();
    const t = setInterval(beat, HEARTBEAT_EVERY_MS);
    return () => clearInterval(t);
  }, [roomState?.id, applyRow]);

  // ── Host reports the playback position ─────────────────────────────────────
  const isHost = !!roomState && roomState.hostId === user.id;
  useEffect(() => {
    if (!roomState?.id || roomState.status !== 'playing' || !isHost) return;
    const t = setInterval(() => {
      const room = roomRef.current;
      if (!room || !isPlayingRef.current || currentRef.current?.id !== room.currentSong?.id) return;
      roomApi.update(room.id, { position: positionRef.current }).then(applyRow).catch(() => {});
    }, HOST_POSITION_EVERY_MS);
    return () => clearInterval(t);
  }, [roomState?.id, roomState?.status, isHost, applyRow]);

  // ── Local play / pause (any control, any member) → whole room ──────────────
  useEffect(() => {
    if (suppressPlayEchoRef.current) { suppressPlayEchoRef.current = false; return; }
    const room = roomRef.current;
    if (!room || room.status !== 'playing') return;
    if (currentRef.current?.id !== room.currentSong?.id) return;
    if (room.isPlaying === localIsPlaying) return;
    pushUpdate({ is_playing: localIsPlaying, position: positionRef.current });
  }, [localIsPlaying, pushUpdate]);

  // ── Local song change (song ended, next/prev from any player) → whole room ─
  useEffect(() => {
    const room = roomRef.current;
    if (!room || room.status !== 'playing' || !current) return;
    if (room.currentSong?.id === current.id) return;
    const idx = room.queue.findIndex(s => s.id === current.id);
    if (idx < 0) return; // a song outside the room queue (e.g. autoplay) doesn't take over the room
    pushUpdate({ current_song: songToJson(current), current_index: idx, position: 0, is_playing: true });
  }, [current?.id, pushUpdate]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Auto-start once friends have joined ────────────────────────────────────
  useEffect(() => {
    if (!roomState || roomState.status !== 'waiting' || !isHost) return;
    if (roomState.members.length < MIN_MEMBERS) return;
    const t = setTimeout(() => { startRoom(); }, AUTO_START_DELAY);
    return () => clearTimeout(t);
  }, [roomState?.status, roomState?.members.length, isHost]); // eslint-disable-line react-hooks/exhaustive-deps

  // After a reload, rejoin the room we were in (whatever screen we're on)
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current || user.isGuest) return;
    restoredRef.current = true;
    let saved: string | null = null;
    try { saved = sessionStorage.getItem(ROOM_KEY); } catch { /* ignore */ }
    if (saved && !roomRef.current) {
      roomApi.get(saved, -1)
        .then(r => { if (r.room && !roomRef.current) { versionRef.current = -1; setRoomState(rowToState(r.room)); applyRow(r.room); } })
        .catch(() => { try { sessionStorage.removeItem(ROOM_KEY); } catch { /* ignore */ } });
    }
  }, [user.isGuest, applyRow]);

  // Remember the room for reloads
  useEffect(() => {
    try { if (roomState?.id) sessionStorage.setItem(ROOM_KEY, roomState.id); } catch { /* ignore */ }
  }, [roomState?.id]);

  // ── Actions ────────────────────────────────────────────────────────────────

  const enter = useCallback((row: RoomRow) => {
    versionRef.current = -1;
    setRoomState(rowToState(row));
    applyRow(row);
  }, [applyRow]);

  const createRoom = useCallback(async (maxMembers: number = MAX_MEMBERS): Promise<boolean> => {
    if (user.isGuest) return false;
    setIsLoading(true); setError(null);
    try {
      const seed = currentRef.current ? [songToJson(currentRef.current)] : [];
      enter(await roomApi.create(maxMembers, seed));
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the room');
      return false;
    } finally { setIsLoading(false); }
  }, [user.isGuest, enter]);

  const joinRoom = useCallback(async (code: string): Promise<boolean> => {
    if (user.isGuest) return false;
    setIsLoading(true); setError(null);
    try {
      enter(await roomApi.join(code.trim().toUpperCase()));
      return true;
    } catch (err) {
      setError(err instanceof ApiError && err.status === 404 ? 'No room with that code'
        : err instanceof Error ? err.message : 'Could not join the room');
      return false;
    } finally { setIsLoading(false); }
  }, [user.isGuest, enter]);

  const restoreRoom = useCallback(async (roomId: string): Promise<boolean> => {
    if (user.isGuest || roomRef.current) return false;
    setIsLoading(true);
    try {
      const r = await roomApi.get(roomId, -1);
      if (!r.room) throw new Error('missing');
      enter(r.room);
      return true;
    } catch {
      try { sessionStorage.removeItem(ROOM_KEY); } catch { /* ignore */ }
      return false;
    } finally { setIsLoading(false); }
  }, [user.isGuest, enter]);

  const leaveRoom = useCallback(async (): Promise<void> => {
    const room = roomRef.current;
    if (!room) return;
    roomApi.leave(room.id).catch(() => {});
    clearPlayer();
    versionRef.current = -1;
    lastRowRef.current = null;
    try { sessionStorage.removeItem(ROOM_KEY); } catch { /* ignore */ }
    setRoomState(null);
  }, [clearPlayer]);

  /** Host: start the session now (uses the queue, the current song, or trending). */
  const startRoom = useCallback(async () => {
    const room = roomRef.current;
    if (!room || room.status !== 'waiting') return;
    let queue = room.queue;
    if (!queue.length && currentRef.current) queue = [currentRef.current];
    if (!queue.length) queue = (await getTrendingSongs(10).catch(() => [])).slice(0, 10);
    if (!queue.length) { setError('Add a song to the queue first'); return; }
    await pushUpdate({
      status: 'playing', queue: queue.map(songToJson), current_song: songToJson(queue[0]),
      current_index: 0, position: 0, is_playing: true,
    });
  }, [pushUpdate]);

  /** Play a song for everyone right now (adds it to the queue if needed). */
  const playSongNow = useCallback(async (song: Song) => {
    const room = roomRef.current;
    if (!room) return;
    const queue = room.queue.some(s => s.id === song.id) ? room.queue : [...room.queue.slice(0, room.currentIndex + 1), song, ...room.queue.slice(room.currentIndex + 1)];
    const index = queue.findIndex(s => s.id === song.id);
    await pushUpdate({
      status: 'playing', queue: queue.map(songToJson), current_song: songToJson(song),
      current_index: index, position: 0, is_playing: true,
    });
  }, [pushUpdate]);

  const playFromQueue = useCallback(async (index: number) => {
    const room = roomRef.current;
    if (!room || index < 0 || index >= room.queue.length) return;
    await pushUpdate({
      status: 'playing', current_song: songToJson(room.queue[index]),
      current_index: index, position: 0, is_playing: true,
    });
  }, [pushUpdate]);

  const playNext = useCallback(async () => {
    const room = roomRef.current;
    if (!room || !room.queue.length) return;
    await playFromQueue((room.currentIndex + 1) % room.queue.length);
  }, [playFromQueue]);

  const playPrevious = useCallback(async () => {
    const room = roomRef.current;
    if (!room || !room.queue.length) return;
    if (positionRef.current > 5) { await pushUpdate({ position: 0 }); playerRef.current.seek(0); return; }
    await playFromQueue(room.currentIndex === 0 ? room.queue.length - 1 : room.currentIndex - 1);
  }, [playFromQueue, pushUpdate]);

  const addToQueue = useCallback(async (song: Song) => {
    const room = roomRef.current;
    if (!room || room.queue.some(s => s.id === song.id)) return;
    await pushUpdate({ queue: [...room.queue, song].map(songToJson) });
  }, [pushUpdate]);

  const removeFromQueue = useCallback(async (index: number) => {
    const room = roomRef.current;
    if (!room || index < 0 || index >= room.queue.length || index === room.currentIndex) return;
    const queue = room.queue.filter((_, i) => i !== index);
    await pushUpdate({
      queue: queue.map(songToJson),
      current_index: room.currentIndex > index ? room.currentIndex - 1 : room.currentIndex,
    });
  }, [pushUpdate]);

  const togglePlayPause = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    if (room.status === 'waiting') { await startRoom(); return; }
    await pushUpdate({ is_playing: !room.isPlaying, position: positionRef.current });
  }, [pushUpdate, startRoom]);

  return {
    roomState,
    isLoading,
    error,
    clearError: () => setError(null),
    isHost,
    createRoom,
    joinRoom,
    leaveRoom,
    restoreRoom,
    startRoom,
    playSongNow,
    addToQueue,
    playFromQueue,
    playNext,
    playPrevious,
    removeFromQueue,
    togglePlayPause,
  };
}

// ─── App-wide room (keeps syncing while you browse other screens) ────────────

type RoomApi = ReturnType<typeof useRoomEngine>;
const RoomContext = createContext<RoomApi | null>(null);

/** Mount once inside <PlayerProvider>: the room keeps playing in sync app-wide. */
export function RoomProvider({ children }: { children: ReactNode }) {
  const value = useRoomEngine();
  return createElement(RoomContext.Provider, { value }, children);
}

export function useRoom(): RoomApi {
  const ctx = useContext(RoomContext);
  if (!ctx) throw new Error('useRoom must be used within <RoomProvider>');
  return ctx;
}

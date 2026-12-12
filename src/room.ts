import { useEffect, useRef, useState, useCallback } from 'react';
import { api, ApiError } from './api';
import { usePlayer } from './player';
import { usePlayback } from './player';
import { useCurrentUser } from './auth';
import type { Song } from './types';
import { getTrendingSongs } from './saavn';

export type RoomStatus = 'waiting' | 'playing';

export type RoomUser = {
  id: string;
  name: string;
  avatar?: string;
};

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
export const POSITION_SYNC_INTERVAL = 2000;
export const POSITION_DRIFT_THRESHOLD = 2;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function jsonToSong(json: any): Song {
  return {
    id: json.id,
    title: json.title,
    artist: json.artist,
    album: json.album || '',
    year: json.year || 0,
    duration: json.duration || 0,
    hue: json.hue || 200,
    hue2: json.hue2 || 200,
    src: json.src || '',
    genre: json.genre || '',
    imageUrl: json.imageUrl,
  };
}

function songToJson(song: Song | null) {
  if (!song) return null;
  return {
    id: song.id,
    title: song.title,
    artist: song.artist,
    album: song.album,
    year: song.year,
    duration: song.duration,
    hue: song.hue,
    hue2: song.hue2,
    src: song.src,
    genre: song.genre,
    imageUrl: song.imageUrl,
  };
}

// ─── Backend calls (/api/rooms on Neon) ──────────────────────────────────────

/* eslint-disable @typescript-eslint/no-explicit-any */
type RoomRow = any;

const roomApi = {
  create: (maxMembers: number, queue: unknown[]) =>
    api<{ room: RoomRow }>('rooms', { body: { action: 'create', maxMembers, queue } }).then(r => r.room),
  join: (code: string) =>
    api<{ room: RoomRow }>('rooms', { body: { action: 'join', code } }).then(r => r.room),
  get: (id: string, since: number) =>
    api<{ room?: RoomRow; unchanged?: boolean }>('rooms', { query: { action: 'get', id, since } }),
  update: (id: string, patch: Record<string, unknown>) =>
    api<{ room: RoomRow }>('rooms', { body: { action: 'update', id, patch } }).then(r => r.room),
  leave: (id: string) =>
    api('rooms', { body: { action: 'leave', id } }),
};

function rowToState(row: RoomRow, fallbackQueue: Song[] = []): RoomState {
  return {
    id: row.id,
    code: row.code,
    hostId: row.host_id,
    members: row.members ?? [],
    currentSong: row.current_song ? jsonToSong(row.current_song) : null,
    isPlaying: !!row.is_playing,
    status: row.status,
    position: row.position || 0,
    maxMembers: row.max_members || MAX_MEMBERS,
    queue: row.queue ? row.queue.map((s: any) => jsonToSong(s)) : fallbackQueue,
    currentIndex: row.current_index || 0,
    lastChangedBy: row.last_changed_by || null,
  };
}

/** Poll faster while the app is visible, slower in the background */
const POLL_VISIBLE_MS = 1000;
const POLL_HIDDEN_MS = 3000;

export function useRoom() {
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const positionSyncRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoStartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isHostRef = useRef(false);
  const versionRef = useRef(-1);
  const { togglePlay, seek, playSongs, current, isPlaying: localIsPlaying, clearPlayer } = usePlayer();
  const { position } = usePlayback();
  const user = useCurrentUser();

  const positionRef = useRef(position);
  const isPlayingRef = useRef(false);
  const currentRef = useRef(current);
  const userIdRef = useRef(user.id);
  const roomRef = useRef<RoomState | null>(null);

  useEffect(() => { positionRef.current = position; }, [position]);
  useEffect(() => { currentRef.current = current; }, [current]);
  useEffect(() => { userIdRef.current = user.id; }, [user.id]);
  useEffect(() => { isPlayingRef.current = localIsPlaying; }, [localIsPlaying]);
  useEffect(() => { roomRef.current = roomState; }, [roomState]);

  useEffect(() => {
    isHostRef.current = !!roomState && roomState.hostId === user.id;
  }, [roomState?.hostId, user.id]);

  // Latest player controls, readable from async callbacks without re-subscribing
  const playerRef = useRef({ togglePlay, seek, playSongs });
  useEffect(() => { playerRef.current = { togglePlay, seek, playSongs }; }, [togglePlay, seek, playSongs]);

  /**
   * Apply a room row from the server (poll result or the response to our own
   * write). Mirrors the old realtime handler: followers follow the room,
   * the host only reacts when someone else changed the song.
   */
  const applyRemote = useCallback((row: RoomRow) => {
    if (!row || typeof row.version !== 'number') return;
    if (row.version <= versionRef.current) return; // stale / out of order
    versionRef.current = row.version;

    setRoomState(prev => {
      if (!prev || prev.id !== row.id) return prev;
      const updated = rowToState(row, prev.queue);
      const isHost = updated.hostId === userIdRef.current;
      isHostRef.current = isHost;
      const { playSongs: play, seek: seekTo, togglePlay: toggle } = playerRef.current;

      const songChanged = updated.currentSong?.id !== prev.currentSong?.id;
      const statusStarted = updated.status === 'playing' && prev.status === 'waiting';

      if (!isHost) {
        if ((statusStarted || songChanged) && updated.currentSong) {
          play(updated.queue.length > 0 ? updated.queue : [updated.currentSong], updated.currentSong.id);
          setTimeout(() => seekTo(updated.position), 150);
        } else if (!songChanged) {
          if (updated.isPlaying !== prev.isPlaying) {
            if (updated.isPlaying !== isPlayingRef.current) toggle();
          } else if (updated.status === 'playing' && Math.abs(updated.position - positionRef.current) > POSITION_DRIFT_THRESHOLD) {
            seekTo(updated.position);
          }
        }
      } else if (songChanged && updated.currentSong && updated.lastChangedBy !== userIdRef.current) {
        play(updated.queue, updated.currentSong.id);
        setTimeout(() => seekTo(updated.position), 150);
      } else if (!songChanged && updated.isPlaying !== prev.isPlaying && updated.lastChangedBy !== userIdRef.current) {
        // A member toggled play/pause for everyone
        if (updated.isPlaying !== isPlayingRef.current) toggle();
      }
      return updated;
    });
  }, []);

  /** Send a change to the room and apply the result right away. */
  const pushUpdate = useCallback(async (patch: Record<string, unknown>) => {
    const room = roomRef.current;
    if (!room) return;
    try {
      applyRemote(await roomApi.update(room.id, patch));
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setError('Room closed');
    }
  }, [applyRemote]);

  const clearTimers = useCallback(() => {
    if (positionSyncRef.current) clearInterval(positionSyncRef.current);
    if (autoStartTimerRef.current) clearTimeout(autoStartTimerRef.current);
    positionSyncRef.current = null;
    autoStartTimerRef.current = null;
  }, []);

  const stopPositionSync = useCallback(() => {
    if (positionSyncRef.current) {
      clearInterval(positionSyncRef.current);
      positionSyncRef.current = null;
    }
  }, []);

  // ── Host: broadcast playback position ──────────────────────────────────────
  useEffect(() => {
    stopPositionSync();
    if (!roomState || roomState.status !== 'playing' || roomState.hostId !== user.id) return;
    let lastSent = { pos: -10, playing: !isPlayingRef.current };
    positionSyncRef.current = setInterval(() => {
      const pos = positionRef.current;
      const playing = isPlayingRef.current;
      // While paused, only send when something actually changed
      if (!playing && !lastSent.playing && Math.abs(pos - lastSent.pos) < 0.5) return;
      lastSent = { pos, playing };
      pushUpdate({ position: pos, is_playing: playing });
    }, POSITION_SYNC_INTERVAL);
    return stopPositionSync;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomState?.status, roomState?.id, roomState?.hostId, user.id, pushUpdate, stopPositionSync]);

  // ── Auto-start once enough people joined ───────────────────────────────────
  useEffect(() => {
    if (!roomState || roomState.status !== 'waiting') return;
    if (roomState.members.length < MIN_MEMBERS) return;
    if (roomState.hostId !== user.id) return; // only the host starts the room

    if (autoStartTimerRef.current) clearTimeout(autoStartTimerRef.current);
    autoStartTimerRef.current = setTimeout(async () => {
      const room = roomRef.current;
      if (!room || room.status !== 'waiting' || room.members.length < MIN_MEMBERS) return;
      let song = room.queue.length > 0 ? room.queue[0] : currentRef.current;
      let queuePatch: Record<string, unknown> = {};
      if (!song) {
        // Empty room → start with what's trending right now
        const trending = await getTrendingSongs(10).catch(() => [] as Song[]);
        song = trending[0] ?? null;
        if (trending.length) queuePatch = { queue: trending.map(s => songToJson(s)) };
      }
      if (!song) return;
      pushUpdate({
        ...queuePatch,
        status: 'playing',
        current_song: songToJson(song),
        is_playing: true,
        position: 0,
        current_index: 0,
        last_changed_by: true,
      });
    }, AUTO_START_DELAY);

    return () => {
      if (autoStartTimerRef.current) clearTimeout(autoStartTimerRef.current);
      autoStartTimerRef.current = null;
    };
  }, [roomState?.status, roomState?.members.length, roomState?.id, roomState?.hostId, user.id, pushUpdate]);

  // ── Follow the room: poll for changes (replaces Supabase Realtime) ─────────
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
        if (r.room) applyRemote(r.room);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          // Room deleted or we were removed
          setError('Room closed');
          setRoomState(null);
          sessionStorage.removeItem('vibify-room-id');
          return;
        }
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
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [roomState?.id, applyRemote]);

  useEffect(() => clearTimers, [clearTimers]);

  const enterRoom = useCallback((row: RoomRow, fallbackQueue: Song[] = []) => {
    versionRef.current = row.version ?? -1;
    isHostRef.current = row.host_id === userIdRef.current;
    setRoomState(rowToState(row, fallbackQueue));
  }, []);

  const createRoom = useCallback(async (maxMembers: number = MAX_MEMBERS): Promise<boolean> => {
    if (user.isGuest) return false;
    setIsLoading(true);
    setError(null);
    const initialQueue = currentRef.current ? [songToJson(currentRef.current)] : [];
    try {
      const row = await roomApi.create(maxMembers, initialQueue);
      enterRoom(row, currentRef.current ? [currentRef.current] : []);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create room');
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [user.isGuest, enterRoom]);

  const joinRoom = useCallback(async (code: string): Promise<boolean> => {
    if (user.isGuest) return false;
    setIsLoading(true);
    setError(null);
    try {
      const row = await roomApi.join(code);
      enterRoom(row);
      const state = rowToState(row);
      // Joining a room that is already playing → start in sync right away
      if (state.status === 'playing' && state.currentSong && row.host_id !== user.id) {
        playSongs(state.queue.length ? state.queue : [state.currentSong], state.currentSong.id);
        setTimeout(() => seek(state.position), 300);
        if (!state.isPlaying) setTimeout(() => { if (isPlayingRef.current) togglePlay(); }, 600);
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to join room');
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [user.isGuest, user.id, enterRoom, playSongs, seek, togglePlay]);

  const leaveRoom = useCallback(async (): Promise<void> => {
    if (!roomState) return;
    clearTimers();
    stopPositionSync();
    roomApi.leave(roomState.id).catch(() => {});

    // Stop audio and clear the player so the room's song doesn't keep
    // playing in the main PlayerBar after leaving.
    clearPlayer();
    sessionStorage.removeItem('vibify-room-id');
    versionRef.current = -1;
    setRoomState(null);
    isHostRef.current = false;
  }, [roomState, clearTimers, stopPositionSync, clearPlayer]);

  const restoreRoom = useCallback(async (roomId: string): Promise<boolean> => {
    if (user.isGuest || roomState) return false;
    setIsLoading(true);
    setError(null);
    try {
      const r = await roomApi.get(roomId, -1);
      if (!r.room) throw new Error('missing');
      enterRoom(r.room);
      return true;
    } catch {
      sessionStorage.removeItem('vibify-room-id');
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [user.isGuest, roomState, enterRoom]);

  useEffect(() => {
    if (roomState?.id) sessionStorage.setItem('vibify-room-id', roomState.id);
  }, [roomState?.id]);

  const playRoom = useCallback(async (): Promise<void> => {
    if (!roomState || !isHostRef.current) return;
    await pushUpdate({ is_playing: true });
  }, [roomState, pushUpdate]);

  const pauseRoom = useCallback(async (): Promise<void> => {
    if (!roomState || !isHostRef.current) return;
    await pushUpdate({ is_playing: false });
  }, [roomState, pushUpdate]);

  const setRoomSong = useCallback(async (song: Song): Promise<void> => {
    if (!roomState) return;
    await pushUpdate({ current_song: songToJson(song), position: 0, last_changed_by: true });
  }, [roomState, pushUpdate]);

  // Add song to queue - any member can do this
  const addToQueue = useCallback(async (song: Song): Promise<void> => {
    if (!roomState) return;
    const updatedQueue = [...roomState.queue, song];
    await pushUpdate({ queue: updatedQueue.map(s => songToJson(s)), last_changed_by: true });
  }, [roomState, pushUpdate]);

  // Play specific song from queue - any member can do this
  const playFromQueue = useCallback(async (index: number): Promise<void> => {
    if (!roomState || index < 0 || index >= roomState.queue.length) return;
    const song = roomState.queue[index];
    await pushUpdate({
      current_song: songToJson(song),
      current_index: index,
      position: 0,
      is_playing: true,
      last_changed_by: true,
    });
  }, [roomState, pushUpdate]);

  // Play next song in queue - any member can do this
  const playNext = useCallback(async (): Promise<void> => {
    if (!roomState || roomState.queue.length === 0) return;
    await playFromQueue((roomState.currentIndex + 1) % roomState.queue.length);
  }, [roomState, playFromQueue]);

  // Play previous song in queue - any member can do this
  const playPrevious = useCallback(async (): Promise<void> => {
    if (!roomState || roomState.queue.length === 0) return;
    const prevIndex = roomState.currentIndex === 0 ? roomState.queue.length - 1 : roomState.currentIndex - 1;
    await playFromQueue(prevIndex);
  }, [roomState, playFromQueue]);

  // Remove song from queue - any member can do this
  const removeFromQueue = useCallback(async (index: number): Promise<void> => {
    if (!roomState || index < 0 || index >= roomState.queue.length) return;
    const updatedQueue = roomState.queue.filter((_, i) => i !== index);
    const newIndex = roomState.currentIndex > index ? roomState.currentIndex - 1 : roomState.currentIndex;
    await pushUpdate({
      queue: updatedQueue.map(s => songToJson(s)),
      current_index: Math.max(0, newIndex),
      last_changed_by: true,
    });
  }, [roomState, pushUpdate]);

  // Toggle play/pause - any member can do this
  const togglePlayPause = useCallback(async (): Promise<void> => {
    if (!roomState) return;
    await pushUpdate({ is_playing: !roomState.isPlaying, last_changed_by: true });
  }, [roomState, pushUpdate]);

  return {
    roomState,
    isLoading,
    error,
    createRoom,
    joinRoom,
    leaveRoom,
    restoreRoom,
    playRoom,
    pauseRoom,
    setRoomSong,
    addToQueue,
    playFromQueue,
    playNext,
    playPrevious,
    removeFromQueue,
    togglePlayPause,
  };
}

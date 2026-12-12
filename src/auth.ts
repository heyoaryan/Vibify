/**
 * auth.ts — Vibify authentication (own backend on Neon, no Supabase).
 *
 *   useCurrentUser()        → reactive UserProfile (guest when signed out)
 *   useIsLoggedIn()         → boolean
 *   useAuthReady()          → true once the stored session has been checked
 *   signInWithGoogle()      → web redirect, or system browser inside the app
 *   signInWithEmail()       → email + password
 *   signUpWithEmail()       → create account
 *   updateProfileName()     → rename
 *   signOut()               → clear session
 *   onAuthChange(fn)        → subscribe to sign-in / sign-out
 *
 * The session token lives in localStorage; the last profile is cached too so
 * the app opens instantly (and offline) without waiting for the network.
 */

import { useEffect, useState } from 'react';
import { api, ApiError, getToken, setToken } from './api';
import { isNativeApp, postToNative } from './native';

// ─── Types ────────────────────────────────────────────────────────────────────

export type UserProfile = {
  id: string;
  name: string;
  email: string;
  phone?: string;
  avatar?: string;
  isGuest: boolean;
};

type ServerUser = { id: string; email: string; name: string; avatar: string | null };

const PROFILE_KEY = 'vibify-auth-user';

const GUEST_PROFILE: UserProfile = { id: 'guest', name: 'Guest User', email: '', isGuest: true };

function toProfile(u: ServerUser): UserProfile {
  return { id: u.id, name: u.name || u.email.split('@')[0], email: u.email, avatar: u.avatar ?? undefined, isGuest: false };
}

function loadCachedProfile(): UserProfile | null {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    return raw ? (JSON.parse(raw) as UserProfile) : null;
  } catch { return null; }
}

// ─── Internal state ───────────────────────────────────────────────────────────

let _profile: UserProfile = GUEST_PROFILE;
let _ready = false;
const _listeners = new Set<() => void>();
const _authListeners = new Set<(signedIn: boolean) => void>();

function notify() {
  _listeners.forEach(fn => fn());
}

function applyUser(user: ServerUser | null, token?: string | null) {
  const wasSignedIn = !_profile.isGuest;
  const prevId = _profile.id;
  if (token !== undefined) setToken(token);
  if (user) {
    _profile = toProfile(user);
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(_profile)); } catch { /* ignore */ }
  } else {
    _profile = GUEST_PROFILE;
    setToken(null);
    try { localStorage.removeItem(PROFILE_KEY); } catch { /* ignore */ }
  }
  _ready = true;
  notify();
  const signedIn = !_profile.isGuest;
  if (signedIn !== wasSignedIn || (signedIn && prevId !== _profile.id)) {
    _authListeners.forEach(fn => fn(signedIn));
  }
}

/** Ask the server who we are; refreshes the token when it is getting old. */
async function refreshSession(): Promise<void> {
  if (!getToken()) { applyUser(null); return; }
  try {
    const r = await api<{ user: ServerUser; token?: string }>('auth', { query: { action: 'me' } });
    applyUser(r.user, r.token ?? getToken());
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      applyUser(null);
    } else {
      // Offline / server hiccup: keep the cached session so the app still works
      _ready = true;
      notify();
    }
  }
}

/** Accept a token that came back from Google (web redirect or native app). */
async function acceptToken(token: string) {
  setToken(token);
  await refreshSession();
}

let _authError: string | null = null;
export function takeAuthError(): string | null {
  const e = _authError;
  _authError = null;
  return e;
}

// ─── Bootstrap ────────────────────────────────────────────────────────────────

if (typeof window !== 'undefined') {
  // 1. Google redirect lands on  /#vibify_token=…  (or #vibify_auth_error=…)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const hashToken = hash.get('vibify_token');
  const hashError = hash.get('vibify_auth_error');
  if (hashToken || hashError) {
    history.replaceState(history.state, '', window.location.pathname + window.location.search);
    if (hashToken) setToken(hashToken);
    if (hashError) _authError = hashError;
  }

  // 2. Native app hands us a token after Google sign-in in the system browser
  window.__vibifyNativeAuth = (result) => {
    if (result.token) acceptToken(result.token);
    else if (result.error) { _authError = result.error; notify(); }
  };

  // 3. Show the app immediately from cache, then confirm with the server
  const cached = getToken() ? loadCachedProfile() : null;
  if (cached && !hashToken) {
    _profile = cached;
    _ready = true;
  }
  refreshSession();

  // Keep tabs in sync (sign-out in one tab signs out the others)
  window.addEventListener('storage', (e) => {
    if (e.key === 'vibify-auth-token') refreshSession();
  });
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function getCurrentUser(): UserProfile {
  return _profile;
}

export function isAuthReady(): boolean {
  return _ready;
}

/** Subscribe to sign-in / sign-out / account switch. */
export function onAuthChange(fn: (signedIn: boolean) => void): () => void {
  _authListeners.add(fn);
  return () => { _authListeners.delete(fn); };
}

export function useCurrentUser(): UserProfile {
  const [profile, setProfile] = useState<UserProfile>(() => getCurrentUser());
  useEffect(() => {
    setProfile(getCurrentUser());
    const listener = () => setProfile(getCurrentUser());
    _listeners.add(listener);
    return () => { _listeners.delete(listener); };
  }, []);
  return profile;
}

export function useIsLoggedIn(): boolean {
  return !useCurrentUser().isGuest;
}

export function useAuthReady(): boolean {
  const [ready, setReady] = useState(isAuthReady);
  useEffect(() => {
    setReady(isAuthReady());
    const listener = () => setReady(isAuthReady());
    _listeners.add(listener);
    return () => { _listeners.delete(listener); };
  }, []);
  return ready;
}

// ─── Auth actions ─────────────────────────────────────────────────────────────

export async function signInWithGoogle(): Promise<{ error: string | null }> {
  const origin = window.location.origin;
  if (isNativeApp()) {
    // Google refuses sign-in inside WebViews → the app opens the system browser
    postToNative({ type: 'google-signin', url: `${origin}/api/auth?action=google&redirect=${encodeURIComponent('vibify://auth')}` });
    return { error: null };
  }
  window.location.href = `${origin}/api/auth?action=google&redirect=${encodeURIComponent(origin + '/')}`;
  return { error: null };
}

async function emailAuth(body: Record<string, string>): Promise<{ error: string | null }> {
  try {
    const r = await api<{ token: string; user: ServerUser }>('auth', { body });
    applyUser(r.user, r.token);
    return { error: null };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Something went wrong' };
  }
}

export function signInWithEmail(email: string, password: string) {
  return emailAuth({ action: 'login', email, password });
}

export function signUpWithEmail(name: string, email: string, password: string) {
  return emailAuth({ action: 'register', name, email, password });
}

export async function updateProfileName(name: string): Promise<{ error: string | null }> {
  try {
    const r = await api<{ user: ServerUser }>('auth', { body: { action: 'update-profile', name } });
    applyUser(r.user);
    return { error: null };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Could not update name' };
  }
}

export async function signOut(): Promise<void> {
  applyUser(null);
}

/** Permanently delete this account and everything stored with it. */
export async function deleteAccount(): Promise<{ error: string | null }> {
  try {
    await api('auth', { body: { action: 'delete-account', confirm: 'DELETE' } });
    applyUser(null);
    return { error: null };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Could not delete the account' };
  }
}

/** Invalidate every session of this account (all devices), then sign out here. */
export async function signOutEverywhere(): Promise<{ error: string | null }> {
  try {
    await api('auth', { body: { action: 'logout-all' } });
    applyUser(null);
    return { error: null };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Could not sign out everywhere' };
  }
}

// ─── Guest playback gate ──────────────────────────────────────────────────────

const GUEST_LIMIT = 5;
const GUEST_WINDOW_MS = 60 * 60 * 1000;
const GUEST_PLAYBACK_KEY = 'vibify-guest-playback';

type GuestPlayback = { count: number; startedAt: number };

function loadGuestPlayback(): GuestPlayback {
  try {
    const raw = localStorage.getItem(GUEST_PLAYBACK_KEY);
    if (!raw) return { count: 0, startedAt: 0 };
    const p = JSON.parse(raw);
    return { count: Number(p.count) || 0, startedAt: Number(p.startedAt) || 0 };
  } catch {
    return { count: 0, startedAt: 0 };
  }
}

function saveGuestPlayback(s: GuestPlayback) {
  try { localStorage.setItem(GUEST_PLAYBACK_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

function resetGuestIfStale(s: GuestPlayback): GuestPlayback {
  const now = Date.now();
  if (!s.startedAt || now - s.startedAt > GUEST_WINDOW_MS) {
    const fresh = { count: 0, startedAt: now };
    saveGuestPlayback(fresh);
    return fresh;
  }
  return s;
}

export function isGuestUser(): boolean {
  return _profile.isGuest;
}

export function getGuestPlaybackStatus() {
  const s = resetGuestIfStale(loadGuestPlayback());
  return { remaining: Math.max(0, GUEST_LIMIT - s.count), resetAt: s.startedAt + GUEST_WINDOW_MS, limit: GUEST_LIMIT };
}

export function canGuestPlaySong(): boolean {
  if (!isGuestUser()) return true;
  return resetGuestIfStale(loadGuestPlayback()).count < GUEST_LIMIT;
}

export function consumeGuestPlayback(): boolean {
  if (!isGuestUser()) return true;
  let s = resetGuestIfStale(loadGuestPlayback());
  if (s.count >= GUEST_LIMIT) return false;
  s = { count: s.count + 1, startedAt: s.startedAt || Date.now() };
  saveGuestPlayback(s);
  return true;
}

/** Legacy no-op kept so old call-sites compile. */
export function signIn(user: Partial<UserProfile>) { void user; }

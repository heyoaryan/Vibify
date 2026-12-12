/**
 * NativeAudio — an HTMLAudioElement look-alike that plays through the Vibify
 * Android / iOS app's native audio player instead of the WebView.
 *
 * Why: a WebView cannot show lock-screen / notification media controls and
 * Android may stop WebView audio in the background. The app's native player
 * (expo-audio) shows a media notification + lock-screen controls (play,
 * pause, next, previous, seek), keeps playing in the background, and opens the
 * app when the notification is tapped.
 *
 * The web player keeps all its logic; it just gets these objects from
 * makeAudio() when the app advertises `window.VIBIFY_NATIVE.audio`.
 *
 * Web → app:  ReactNativeWebView.postMessage({ type: 'audio', cmd, ... })
 * App → web:  window.__vibifyNativeAudio({ kind: 'status' | 'ended' | 'remote' | 'error', ... })
 */

type NativeStatus = { currentTime: number; duration: number; playing: boolean; isBuffering?: boolean };
type NativeEvent =
  | ({ kind: 'status' } & NativeStatus)
  | { kind: 'ended' }
  | { kind: 'error'; message?: string }
  | { kind: 'remote'; action: 'next' | 'previous' };

declare global {
  interface Window {
    VIBIFY_NATIVE?: { audio?: number; voice?: number; platform?: string; version?: string };
    __vibifyNativeAudio?: (e: NativeEvent) => void;
  }
}

export function hasNativeAudio(): boolean {
  return typeof window !== 'undefined' && !!window.ReactNativeWebView && !!window.VIBIFY_NATIVE?.audio;
}

function send(msg: Record<string, unknown>) {
  window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'audio', ...msg }));
}

export type LockScreenMeta = { title: string; artist: string; album?: string; artworkUrl?: string };

let _meta: LockScreenMeta | null = null;
let _queue: { srcs: string[]; index: number } = { srcs: [], index: 0 };
const QUEUE_WINDOW_BACK = 50;
const QUEUE_MAX = 200;
let _remote: { next?: () => void; previous?: () => void } = {};

/** Song info for the lock screen / notification. */
export function setNativeMetadata(meta: LockScreenMeta | null) {
  _meta = meta;
  if (meta && NativeAudio.active?.src) send({ cmd: 'meta', meta });
}

/**
 * The play queue (song URLs) and the current position in it. The native
 * player holds the same list so lock-screen next / previous work and the
 * lock screen shows the right song's time. Sent as a window around `index`.
 */
export function setNativeQueue(srcs: string[], index: number) {
  const start = Math.max(0, index - QUEUE_WINDOW_BACK);
  const win = srcs.slice(start, start + QUEUE_MAX);
  const next = { srcs: win, index: index - start };
  const changed = next.index !== _queue.index || next.srcs.length !== _queue.srcs.length || next.srcs.some((u, i) => u !== _queue.srcs[i]);
  _queue = next;
  if (changed && NativeAudio.active?.src) send({ cmd: 'queue', queue: queueWith(NativeAudio.active.src), index: _queue.index });
}

/** The queue with the current slot set to the URL actually being played. */
function queueWith(currentSrc: string): string[] {
  const q = _queue.srcs.length ? [..._queue.srcs] : [currentSrc];
  const i = _queue.srcs.length ? _queue.index : 0;
  q[i] = currentSrc;
  // Songs whose URL isn't known yet: a stable placeholder per slot keeps the
  // indexes lined up without making the list look "changed" on every song
  return q.map((u, k) => u || `https://vibify.invalid/pending/${k}`);
}

/** What to do when next / previous is pressed on the lock screen or notification. */
export function onNativeRemote(handlers: { next?: () => void; previous?: () => void }) {
  _remote = handlers;
}

let _ids = 0;

export class NativeAudio extends EventTarget {
  static active: NativeAudio | null = null;

  readonly id = `a${++_ids}`;
  preload = 'auto';
  crossOrigin: string | null = null;
  error: { message: string } | null = null;
  readyState = 0;

  private _src = '';
  private _time = 0;
  private _stamp = 0;
  private _duration = NaN;
  private _paused = true;
  private _volume = 1;
  private _muted = false;

  get src() { return this._src; }
  set src(value: string) {
    this._src = value || '';
    this._time = 0;
    this._duration = NaN;
    this.error = null;
    this.readyState = this._src ? 4 : 0;
    if (NativeAudio.active === this) {
      if (this._src) {
        if (!this._paused) this.startNative(0);
      } else {
        send({ cmd: 'stop' });
      }
    }
    if (this._src) {
      // The native player buffers on play(); tell listeners the source is usable
      setTimeout(() => {
        if (this._src !== value) return;
        this.dispatchEvent(new Event('loadedmetadata'));
        this.dispatchEvent(new Event('canplay'));
      }, 0);
    }
  }

  get currentSrc() { return this._src; }

  get currentTime() {
    if (NativeAudio.active === this && !this._paused && this._stamp) {
      const t = this._time + (performance.now() - this._stamp) / 1000;
      return Number.isFinite(this._duration) && this._duration > 0 ? Math.min(t, this._duration) : t;
    }
    return this._time;
  }
  set currentTime(v: number) {
    this._time = Math.max(0, v || 0);
    this._stamp = performance.now();
    if (NativeAudio.active === this && this._src) send({ cmd: 'seek', at: this._time });
  }

  get duration() { return this._duration; }
  get paused() { return this._paused; }
  get ended() { return false; }

  get volume() { return this._volume; }
  set volume(v: number) {
    this._volume = Math.max(0, Math.min(1, v));
    if (NativeAudio.active === this) send({ cmd: 'volume', volume: this._muted ? 0 : this._volume });
  }
  get muted() { return this._muted; }
  set muted(m: boolean) {
    this._muted = m;
    if (NativeAudio.active === this) send({ cmd: 'volume', volume: m ? 0 : this._volume });
  }

  load() { /* the native side loads on play */ }

  private startNative(at: number) {
    send({
      cmd: 'play',
      id: this.id,
      src: this._src,
      at,
      volume: this._muted ? 0 : this._volume,
      queue: queueWith(this._src),
      index: _queue.srcs.length ? _queue.index : 0,
      meta: _meta,
    });
  }

  play(): Promise<void> {
    if (!this._src) return Promise.resolve();
    const previous = NativeAudio.active;
    NativeAudio.active = this;
    if (previous && previous !== this && !previous._paused) {
      previous._paused = true;
      previous.dispatchEvent(new Event('pause'));
    }
    this.startNative(this._time);
    if (this._paused) {
      this._paused = false;
      this._stamp = performance.now();
      this.dispatchEvent(new Event('play'));
      this.dispatchEvent(new Event('playing'));
    }
    return Promise.resolve();
  }

  pause() {
    if (NativeAudio.active === this) {
      this._time = this.currentTime;
      send({ cmd: 'pause' });
    }
    if (!this._paused) {
      this._paused = true;
      this.dispatchEvent(new Event('pause'));
    }
  }

  /** Apply a status report from the native player. */
  handleNative(e: NativeEvent) {
    if (e.kind === 'status') {
      this._time = e.currentTime;
      this._stamp = performance.now();
      if (e.duration > 0 && e.duration !== this._duration) {
        this._duration = e.duration;
        this.dispatchEvent(new Event('durationchange'));
      }
      // Paused / resumed from the lock screen, notification, headphones…
      if (e.playing && this._paused) {
        this._paused = false;
        this.dispatchEvent(new Event('play'));
      } else if (!e.playing && !this._paused && !e.isBuffering) {
        this._paused = true;
        this.dispatchEvent(new Event('pause'));
      }
      this.dispatchEvent(new Event('timeupdate'));
    } else if (e.kind === 'ended') {
      this._paused = true;
      this._time = Number.isFinite(this._duration) ? this._duration : this._time;
      this.dispatchEvent(new Event('ended'));
    } else if (e.kind === 'error') {
      this.error = { message: e.message || 'Playback failed' };
      this.dispatchEvent(new Event('error'));
    }
  }
}

if (typeof window !== 'undefined') {
  let lastRemote = 0;
  let lastEnded = 0;
  window.__vibifyNativeAudio = (e: NativeEvent) => {
    if (e.kind === 'remote') {
      // one press = one skip, even if the native side reports it twice
      if (Date.now() - lastRemote < 700) return;
      lastRemote = Date.now();
      if (e.action === 'next') _remote.next?.();
      else _remote.previous?.();
      return;
    }
    if (e.kind === 'ended') {
      if (Date.now() - lastEnded < 1500) return;
      lastEnded = Date.now();
    }
    NativeAudio.active?.handleNative(e);
  };
}

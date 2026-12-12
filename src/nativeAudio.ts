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
  | { kind: 'remote'; action: 'next' | 'previous' }
  // The native player moved to another song by itself (song ended → next item,
  // or lock-screen / notification / headphone next & previous). `src` is the
  // song it is playing now; the website follows it to that exact song.
  | { kind: 'track'; src: string; natural?: boolean; dir?: number };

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
let _queue: { srcs: string[]; metas: (LockScreenMeta | null)[]; index: number } = { srcs: [], metas: [], index: 0 };
let _start = -1;          // where the window sent to the app starts in the full queue
const QUEUE_BACK = 20;    // songs kept before the current one
const QUEUE_SLACK = 60;   // the window start only moves after this many songs (no reload every song)
const QUEUE_MAX = 150;
type RemoteHandlers = {
  next?: () => void;
  previous?: () => void;
  track?: (src: string, natural: boolean, dir: number) => void;
};
let _remote: RemoteHandlers = {};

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
export function setNativeQueue(srcs: string[], index: number, metas: (LockScreenMeta | null)[] = []) {
  if (!srcs.length || index < 0 || index >= srcs.length) {
    _queue = { srcs: [], metas: [], index: 0 };
    _start = -1;
    return;
  }
  // Only songs whose URL is known go to the native player, as one unbroken run
  // around the current song: the player never moves onto a song it can't play.
  const ok = (k: number) => k === index || !!srcs[k];
  let lo = index;
  // keep the old start while it's still usable so the list isn't rebuilt every song
  if (_start >= 0 && _start <= index && index - _start <= QUEUE_SLACK) {
    let k = index;
    while (k > _start && ok(k - 1)) k--;
    if (k === _start) lo = _start;
  }
  if (lo === index) while (lo > 0 && index - lo < QUEUE_BACK && ok(lo - 1)) lo--;
  let hi = index;
  while (hi + 1 < srcs.length && hi + 1 - lo < QUEUE_MAX && ok(hi + 1)) hi++;
  _start = lo;
  // each song's name / artist / artwork goes with it, so the app updates the
  // lock screen the moment it changes song — even while the website is asleep
  const next = { srcs: srcs.slice(lo, hi + 1), metas: metas.slice(lo, hi + 1), index: index - lo };
  const changed = next.index !== _queue.index || next.srcs.length !== _queue.srcs.length || next.srcs.some((u, i) => u !== _queue.srcs[i]);
  _queue = next;
  // Only while the song being played is the one at `index` — when the song is
  // changing, the play command that follows carries the new queue itself.
  const active = NativeAudio.active?.src;
  if (changed && active && active === srcs[index]) send({ cmd: 'queue', queue: queueWith(active), metas: _queue.metas, index: _queue.index });
}

/** The queue with the current slot set to the URL actually being played. */
function queueWith(currentSrc: string): string[] {
  const q = _queue.srcs.length ? [..._queue.srcs] : [currentSrc];
  const i = _queue.srcs.length ? _queue.index : 0;
  q[i] = currentSrc;
  return q;
}

/** What to do when next / previous is pressed on the lock screen or notification. */
export function onNativeRemote(handlers: RemoteHandlers) {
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
      metas: _queue.srcs.length ? _queue.metas : [_meta],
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
    if (e.kind === 'track') {
      // absolute ("now playing X"), so a repeated report can never skip twice
      if (e.src) _remote.track?.(e.src, !!e.natural, e.dir ?? 1);
      return;
    }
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

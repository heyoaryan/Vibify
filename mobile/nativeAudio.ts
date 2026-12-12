/**
 * Native audio for the Vibify app.
 *
 * The website (in the WebView) sends playback commands; this plays them with
 * expo-audio so Android/iOS show a media notification + lock-screen controls
 * (with progress and time), keep playing in the background, and open the app
 * when the notification is tapped.
 *
 * The native playlist mirrors the website's queue. Changing songs is a
 * skipTo() on that playlist — it is NOT torn down and rebuilt per song, and the
 * lock screen is activated once (later only its metadata is updated). Rebuilding
 * per song re-created the media session mid-transition, which left the lock
 * screen showing "--:--" and another track's length.
 */
import { createAudioPlaylist, setAudioModeAsync, type AudioMetadata, type AudioPlaylist } from 'expo-audio';

type WebMeta = { title: string; artist: string; album?: string; artworkUrl?: string };

export type WebAudioCommand =
  | { cmd: 'play'; src: string; at?: number; volume?: number; queue?: string[]; metas?: (WebMeta | null)[]; index?: number; meta?: WebMeta | null }
  | { cmd: 'queue'; queue: string[]; metas?: (WebMeta | null)[]; index: number }
  | { cmd: 'pause' }
  | { cmd: 'seek'; at: number }
  | { cmd: 'volume'; volume: number }
  | { cmd: 'meta'; meta: WebMeta }
  | { cmd: 'stop' };

export type NativeAudioEvent =
  | { kind: 'status'; currentTime: number; duration: number; playing: boolean; isBuffering: boolean }
  | { kind: 'ended' }
  | { kind: 'error'; message?: string }
  | { kind: 'remote'; action: 'next' | 'previous' }
  // "now playing src" — sent when the player moved by itself (song ended → next
  // item, or lock-screen / notification / headphone buttons). Absolute, so the
  // website goes to that exact song and a repeated report can't skip twice.
  | { kind: 'track'; src: string; natural: boolean; dir: number };

const LOCK_OPTIONS = { showNextTrack: true, showPreviousTrack: true };

/**
 * Small artwork for the notification / lock screen. expo-audio puts the whole
 * decoded bitmap into the notification: a 500×500 image is ~1 MB, Android's
 * limit for one such message is 1 MB, and a few quick song changes in a row
 * pushed it over → the app was killed. 150×150 is ~90 KB.
 */
function smallArt(url?: string): string | undefined {
  if (!url) return undefined;
  return url.replace(/\d{2,4}x\d{2,4}(?=[._-])/, '150x150');
}

function toMeta(m?: WebMeta | null): AudioMetadata {
  if (!m) return {};
  return { title: m.title, artist: m.artist, albumTitle: m.album ?? 'Vibify', artworkUrl: smallArt(m.artworkUrl) };
}

const sameMeta = (a?: WebMeta | null, b?: WebMeta | null) =>
  !!a && !!b && a.title === b.title && a.artist === b.artist && a.artworkUrl === b.artworkUrl;

/** Run a listener body; an error must never reach React Native (a release build would close the app). */
function safe<A extends unknown[]>(fn: (...args: A) => void) {
  return (...args: A) => { try { fn(...args); } catch (err) { console.warn('[vibify audio]', err); } };
}


export class NativeAudioController {
  private playlist: AudioPlaylist | null = null;
  private sources: string[] = [];          // what the native playlist currently holds
  private index = 0;                       // the index we asked for
  private pending: { queue: string[]; index: number } | null = null; // applied at the next song change
  private finishedAt = 0;
  private endedSentAt = 0;
  /** After we load/skip, ignore stray track changes until the player reaches our target. */
  private settleUntil = 0;
  private reconcilePending = false;
  private followed = new Map<string, number>(); // songs we told the website about → when
  /** Last known position of the playing item — tells a natural song end from a skip. */
  private lastTime = 0;
  private lastDuration = 0;
  private lockScreenActive = false;
  private meta: WebMeta | null = null;
  private metaBySrc = new Map<string, WebMeta>(); // name / artist / art of every queued song
  private shownMeta: WebMeta | null = null;      // what the lock screen shows now
  private lastMetaAt = 0;
  private lastChangeAt = 0;  // last song change (ours or the player's)
  private subs: Array<{ remove: () => void }> = [];

  constructor(private emit: (e: NativeAudioEvent) => void) {}

  async init() {
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix', // required for lock-screen controls
    }).catch(() => {});
    const pl = createAudioPlaylist({ sources: [], updateInterval: 500, loop: 'none' });
    this.playlist = pl;

    const statusSub = pl.addListener('playlistStatusUpdate', safe((s) => {
      if (s.didJustFinish) {
        // the last song in the native playlist ended
        this.finishedAt = Date.now();
        this.sendEnded();
        return;
      }
      this.lastTime = s.currentTime || 0;
      if (s.duration > 0) this.lastDuration = s.duration;
      // Status reports keep coming while the phone is locked (JS timers don't),
      // so they drive the delayed work
      this.flushMeta(s.duration > 0 && !s.isBuffering);
      this.reconcile();
      this.emit({
        kind: 'status',
        currentTime: s.currentTime || 0,
        duration: s.duration || 0,
        playing: !!s.playing,
        isBuffering: !!s.isBuffering,
      });
    }));
    const trackSub = pl.addListener('trackChanged', safe(({ currentIndex, previousIndex }) => {
      const wasNearEnd = this.lastDuration > 0 && this.lastTime >= this.lastDuration - 2.5;
      this.lastChangeAt = Date.now();
      this.lastTime = 0;
      this.lastDuration = 0;
      // Show the new song's name right away from our own list — the website may
      // be asleep while the phone is locked, so don't wait for it
      this.showMetaFor(this.sources[currentIndex]);
      if (currentIndex === this.index) return; // the change we asked for
      if (Date.now() < this.settleUntil) {
        // stray transitions while we clear / add / skip (e.g. to index 0). Check
        // once things settle, in case a real button press happened meanwhile.
        this.reconcilePending = true;
        return;
      }
      this.follow(currentIndex, wasNearEnd && currentIndex === previousIndex + 1, currentIndex > previousIndex ? 1 : -1);
    }));
    this.subs.push(statusSub as unknown as { remove: () => void }, trackSub as unknown as { remove: () => void });
  }

  private rememberMetas(queue: string[], metas?: (WebMeta | null)[]) {
    if (!metas?.length) return;
    if (this.metaBySrc.size > 600) this.metaBySrc.clear();
    queue.forEach((src, i) => { const m = metas[i]; if (src && m?.title) this.metaBySrc.set(src, m); });
  }

  private showMetaFor(src: string | undefined) {
    const m = src ? this.metaBySrc.get(src) : undefined;
    if (m) this.pushMeta(m);
  }

  /**
   * Update the lock screen / notification. Coalesced: when songs change quickly
   * (5 nexts in a row) only the song it lands on is sent, once — every update
   * rebuilds the notification, so a burst of them is what used to overload it.
   */
  private pushMeta(m: WebMeta | null) {
    if (!m) return;
    if (!sameMeta(m, this.meta)) this.lastChangeAt = Date.now();
    this.meta = m; // sent by flushMeta once the song has settled
  }

  /**
   * Send the wanted name / art to the lock screen if it isn't showing yet.
   * Only from a player status report (every 500 ms — they keep coming while
   * the phone is locked, JS timers don't) and only once the song change is
   * over: updating the media session in the middle of a track change crashed
   * the app and lost the lock-screen timeline.
   */
  private flushMeta(settled: boolean) {
    const want = this.meta;
    if (!want || !this.lockScreenActive || !this.playlist || sameMeta(want, this.shownMeta)) return;
    const quiet = Date.now() - this.lastChangeAt;
    if (quiet < 700 || (!settled && quiet < 4000)) return;
    if (Date.now() - this.lastMetaAt < 1000) return;
    this.lastMetaAt = Date.now();
    this.shownMeta = want;
    this.playlist.updateLockScreenMetadata(toMeta(want));
  }

  /** Tell the website which song the player is on now. */
  private follow(i: number, natural: boolean, dir: number) {
    this.index = i;
    if (Date.now() - this.finishedAt < 2500) return;
    const src = this.sources[i];
    if (!src) return;
    this.followed.set(src, Date.now());
    if (this.followed.size > 30) this.followed.delete(this.followed.keys().next().value as string);
    this.emit({ kind: 'track', src, natural, dir });
  }

  /** After our own changes settle: did a real button press happen meanwhile? */
  private reconcile() {
    const pl = this.playlist;
    if (!this.reconcilePending || !pl || Date.now() < this.settleUntil) return;
    this.reconcilePending = false;
    const i = pl.currentIndex;
    if (i >= 0 && i !== this.index) this.follow(i, false, i > this.index ? 1 : -1);
  }

  private sendEnded() {
    if (Date.now() - this.endedSentAt < 1500) return; // one "ended" per song
    this.endedSentAt = Date.now();
    this.emit({ kind: 'ended' });
  }

  /*
   * Why the playlist is handled this way: Android's media session (Media3)
   * crashes the app with "Invalid PlayerInfo update, old index: N (count=N+1),
   * new index = N+1" when the player jumps to an item that was only just added
   * (add + skipTo in one go — exactly what happened when autoplay appended songs
   * at the end of the queue, a few songs in). So:
   *   • the player only ever jumps to items it already had before this change;
   *   • a song that isn't in the list yet starts a NEW list with that song at
   *     index 0 — no jump at all.
   */

  /** Replace the native playlist with `list`, playing its first song (index 0 — no jump). */
  private loadFrom(list: string[], at: number) {
    const pl = this.playlist;
    if (!pl || !list.length) return;
    this.index = 0; // set first so the resulting trackChanged is recognised as ours
    this.settleUntil = Date.now() + 2000;
    pl.clear();
    list.forEach(uri => pl.add({ uri }));
    this.sources = [...list];
    this.pending = null;
    if (at > 1) pl.seekTo(at).catch(() => {});
  }

  private load(queue: string[], index: number, at: number) {
    this.loadFrom(queue.slice(index, index + 150), at);
  }

  private skip(index: number) {
    const pl = this.playlist;
    if (!pl || index < 0 || index >= this.sources.length) return;
    this.index = index;
    // Already on it (e.g. the lock screen moved there first): don't restart the song
    if (pl.currentIndex === index) return;
    this.settleUntil = Date.now() + 1500;
    pl.skipTo(index);
  }

  /**
   * Where the native list sits inside the website's queue: k such that
   * sources === queue.slice(k, k + sources.length) (or the queue ends inside it).
   * -1 if it doesn't line up.
   */
  private offsetIn(queue: string[], index: number): number {
    const n = this.sources.length;
    if (!n) return -1;
    const fits = (k: number) => {
      if (k < 0 || k >= queue.length) return false;
      const m = Math.min(n, queue.length - k);
      for (let j = 0; j < m; j++) if (this.sources[j] !== queue[k + j]) return false;
      return true;
    };
    const p = this.sources.indexOf(queue[index]);
    if (p >= 0 && fits(index - p)) return index - p;
    for (let k = 0; k < queue.length; k++) if (queue[k] === this.sources[0] && fits(k)) return k;
    return -1;
  }

  /** Bring the native playlist in line with the website's queue. */
  private syncQueue(queue: string[], index: number, songChanging: boolean, at = 0) {
    const pl = this.playlist;
    if (!pl || !queue.length) return;
    const k = this.offsetIn(queue, index);
    const target = k >= 0 ? index - k : -1;
    if (k >= 0 && target >= 0 && target < this.sources.length) {
      // the song is already in the list: jump there (safe), then append any new
      // songs after the list — never jumping onto one of those
      const before = this.sources.length;
      this.skip(target);
      const extra = queue.slice(k + before, k + 150);
      if (extra.length) {
        extra.forEach(uri => pl.add({ uri }));
        this.sources = [...this.sources, ...extra];
      }
      this.pending = null;
    } else if (!songChanging && this.sources[pl.currentIndex] === queue[index]) {
      // the same song keeps playing — don't interrupt it, apply at the next change
      this.pending = { queue, index };
    } else {
      this.load(queue, index, at);
    }
  }

  private activateLockScreen() {
    const pl = this.playlist;
    if (!pl) return;
    try {
      if (!this.lockScreenActive) {
        pl.setActiveForLockScreen(true, toMeta(this.meta), LOCK_OPTIONS);
        this.lockScreenActive = true;
        this.shownMeta = this.meta;
      } else {
        this.pushMeta(this.meta);
      }
    } catch { /* lock screen unavailable */ }
  }

  handle(command: WebAudioCommand) {
    const pl = this.playlist;
    if (!pl) return;
    try {
      switch (command.cmd) {
        case 'play': {
          // The website catching up on a song the player already moved past
          // (quick lock-screen nexts): don't drag the player back to it — the
          // website gets the newer song next and follows that.
          const followedAt = this.followed.get(command.src);
          this.followed.delete(command.src);
          if (followedAt && Date.now() - followedAt < 4000 && this.sources[pl.currentIndex] !== command.src) break;

          this.rememberMetas(command.queue ?? [command.src], command.metas);
          // the queue's own entry for this song wins over `meta`, which can lag a song behind
          this.meta = this.metaBySrc.get(command.src) ?? command.meta ?? this.meta;
          if (typeof command.volume === 'number') pl.volume = command.volume;
          const at = command.at ?? 0;
          const queue = command.queue?.length ? command.queue : [command.src];
          const index = command.queue?.length ? Math.max(0, Math.min(command.index ?? 0, queue.length - 1)) : 0;
          const songChanging = this.sources[pl.currentIndex] !== command.src;


          if (this.pending && songChanging) {
            this.load(queue, index, at);
          } else {
            this.syncQueue(queue, index, songChanging, at);
          }
          if (songChanging) this.lastChangeAt = Date.now();
          if (!songChanging && at > 0 && Math.abs((pl.currentTime || 0) - at) > 2) pl.seekTo(at).catch(() => {});
          pl.play();
          this.activateLockScreen();
          break;
        }
        case 'queue':
          this.rememberMetas(command.queue, command.metas);
          this.syncQueue(command.queue, command.index, false);
          break;
        case 'pause':
          pl.pause();
          break;
        case 'seek':
          pl.seekTo(command.at).catch(() => {});
          break;
        case 'volume':
          pl.volume = Math.max(0, Math.min(1, command.volume));
          break;
        case 'meta':
          // only if it belongs to the song actually playing (a late message from
          // the website must not put the previous song's name back)
          if (this.sources[pl.currentIndex] && this.metaBySrc.get(this.sources[pl.currentIndex])?.title !== command.meta.title
            && this.metaBySrc.has(this.sources[pl.currentIndex])) break;
          this.pushMeta(command.meta);
          break;
        case 'stop':
          pl.pause();
          pl.clear();
          this.sources = [];
          this.pending = null;
          if (this.lockScreenActive) { pl.clearLockScreenControls(); this.lockScreenActive = false; this.shownMeta = null; }
          break;
      }
    } catch (err) {
      this.emit({ kind: 'error', message: err instanceof Error ? err.message : 'Native playback failed' });
    }
  }

  destroy() {
    this.subs.forEach(s => { try { s.remove(); } catch { /* ignore */ } });
    try { this.playlist?.destroy(); } catch { /* ignore */ }
    this.playlist = null;
  }
}

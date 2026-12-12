/**
 * Native audio for the Vibify app.
 *
 * The website (in the WebView) sends playback commands; this plays them with
 * expo-audio so Android/iOS show a media notification + lock-screen controls,
 * keep playing in the background, and open the app when the notification is
 * tapped. A 3-track playlist [previous, current, next] lets the lock screen's
 * next / previous buttons work; when the user presses them we tell the website,
 * which advances its queue and sends the new song.
 */
import { createAudioPlaylist, setAudioModeAsync, type AudioMetadata, type AudioPlaylist } from 'expo-audio';

export type WebAudioCommand =
  | { cmd: 'play'; src: string; at?: number; volume?: number; prev?: string; next?: string; meta?: WebMeta | null }
  | { cmd: 'pause' }
  | { cmd: 'seek'; at: number }
  | { cmd: 'volume'; volume: number }
  | { cmd: 'meta'; meta: WebMeta }
  | { cmd: 'stop' };

type WebMeta = { title: string; artist: string; album?: string; artworkUrl?: string };

export type NativeAudioEvent =
  | { kind: 'status'; currentTime: number; duration: number; playing: boolean; isBuffering: boolean }
  | { kind: 'ended' }
  | { kind: 'error'; message?: string }
  | { kind: 'remote'; action: 'next' | 'previous' };

const LOCK_OPTIONS = { showNextTrack: true, showPreviousTrack: true };

function toMeta(m?: WebMeta | null): AudioMetadata | undefined {
  if (!m) return undefined;
  return { title: m.title, artist: m.artist, albumTitle: m.album ?? 'Vibify', artworkUrl: m.artworkUrl };
}

export class NativeAudioController {
  private playlist: AudioPlaylist | null = null;
  private loadedSrc = '';
  private needsRebuild = false;
  private ignoreTrackChangeUntil = 0;
  private finishedAt = 0;
  private lockScreenActive = false;
  private meta: WebMeta | null = null;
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

    const statusSub = pl.addListener('playlistStatusUpdate', (s) => {
      if (s.didJustFinish) {
        this.finishedAt = Date.now();
        this.emit({ kind: 'ended' });
        return;
      }
      this.emit({
        kind: 'status',
        currentTime: s.currentTime || 0,
        duration: s.duration || 0,
        playing: !!s.playing,
        isBuffering: !!s.isBuffering,
      });
    });
    const trackSub = pl.addListener('trackChanged', ({ currentIndex }) => {
      if (Date.now() < this.ignoreTrackChangeUntil) return;
      this.needsRebuild = true;
      // A song finishing advances the playlist by itself — that's "ended", not a button press
      if (Date.now() - this.finishedAt < 2000) return;
      if (currentIndex === 2) this.emit({ kind: 'remote', action: 'next' });
      else if (currentIndex === 0) this.emit({ kind: 'remote', action: 'previous' });
    });
    this.subs.push(statusSub as unknown as { remove: () => void }, trackSub as unknown as { remove: () => void });
  }

  private rebuild(src: string, prev: string | undefined, next: string | undefined, at: number) {
    const pl = this.playlist;
    if (!pl) return;
    this.ignoreTrackChangeUntil = Date.now() + 1200;
    pl.clear();
    pl.add({ uri: prev || src });
    pl.add({ uri: src });
    pl.add({ uri: next || src });
    pl.skipTo(1);
    if (at > 1) pl.seekTo(at).catch(() => {});
    pl.play();
    this.loadedSrc = src;
    this.needsRebuild = false;
    this.activateLockScreen();
  }

  private activateLockScreen() {
    const pl = this.playlist;
    if (!pl) return;
    try {
      pl.setActiveForLockScreen(true, toMeta(this.meta), LOCK_OPTIONS);
      this.lockScreenActive = true;
    } catch { /* lock screen unavailable */ }
  }

  handle(command: WebAudioCommand) {
    const pl = this.playlist;
    if (!pl) return;
    try {
      switch (command.cmd) {
        case 'play': {
          if (command.meta) this.meta = command.meta;
          if (typeof command.volume === 'number') pl.volume = command.volume;
          const at = command.at ?? 0;
          if (command.src === this.loadedSrc && !this.needsRebuild) {
            if (Math.abs((pl.currentTime || 0) - at) > 2 && at > 0) pl.seekTo(at).catch(() => {});
            pl.play();
            if (!this.lockScreenActive) this.activateLockScreen();
          } else {
            // keep position when only the neighbours changed (after a lock-screen skip)
            const keepAt = command.src === this.loadedSrc ? Math.max(at, pl.currentTime || 0) : at;
            this.rebuild(command.src, command.prev, command.next, keepAt);
          }
          break;
        }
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
          this.meta = command.meta;
          if (this.lockScreenActive) pl.updateLockScreenMetadata(toMeta(command.meta) ?? {});
          break;
        case 'stop':
          pl.pause();
          pl.clear();
          this.loadedSrc = '';
          if (this.lockScreenActive) { pl.clearLockScreenControls(); this.lockScreenActive = false; }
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

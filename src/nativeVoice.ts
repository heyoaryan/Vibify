/**
 * Voice search inside the Vibify app: WebViews have no Web Speech API, so
 * this class mimics `SpeechRecognition` and asks the app to listen natively
 * (the app requests microphone permission on first use).
 */
type Result = ArrayLike<ArrayLike<{ transcript: string; confidence: number }> & { isFinal: boolean }>;
type VoiceEvent =
  | { kind: 'start' }
  | { kind: 'result'; text: string; isFinal: boolean }
  | { kind: 'error'; error: string; message?: string }
  | { kind: 'end' };

declare global {
  interface Window { __vibifyNativeVoice?: (e: VoiceEvent) => void }
}

export function hasNativeVoice(): boolean {
  return typeof window !== 'undefined' && !!window.ReactNativeWebView && !!window.VIBIFY_NATIVE?.voice;
}

let active: NativeSpeechRecognition | null = null;

export class NativeSpeechRecognition {
  continuous = false;
  interimResults = true;
  lang = 'en-IN';
  onresult: ((event: { results: Result }) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;

  start() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the bridge routes events to the running recogniser
    active = this;
    window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'voice', cmd: 'start', lang: this.lang }));
  }
  stop() {
    window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'voice', cmd: 'stop' }));
  }
  abort() { this.stop(); }

  handle(e: VoiceEvent) {
    if (e.kind === 'result') {
      const alt = Object.assign([{ transcript: e.text, confidence: 1 }], { isFinal: e.isFinal });
      this.onresult?.({ results: [alt] });
    } else if (e.kind === 'error') {
      this.onerror?.({ error: e.error === 'not-allowed' ? 'not-allowed' : e.error });
    } else if (e.kind === 'end') {
      this.onend?.();
      if (active === this) active = null;
    }
  }
}

if (typeof window !== 'undefined') {
  window.__vibifyNativeVoice = (e: VoiceEvent) => active?.handle(e);
}

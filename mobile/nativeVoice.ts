/**
 * Voice search for the website inside the app. Android/iOS WebViews have no
 * Web Speech API, so the website asks the app to listen instead.
 *
 * Web → app:  { type: 'voice', cmd: 'start', lang } | { type: 'voice', cmd: 'stop' }
 * App → web:  window.__vibifyNativeVoice({ kind: 'start' | 'result' | 'error' | 'end', ... })
 *
 * The first start asks for microphone (and on iOS speech recognition) permission.
 */
import { Linking } from 'react-native';
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';

export type VoiceCommand = { cmd: 'start'; lang?: string } | { cmd: 'stop' };
export type VoiceEvent =
  | { kind: 'start' }
  | { kind: 'result'; text: string; isFinal: boolean }
  | { kind: 'error'; error: string; message?: string }
  | { kind: 'end' };

export function voiceAvailable(): boolean {
  try { return ExpoSpeechRecognitionModule.isRecognitionAvailable(); } catch { return false; }
}

export class NativeVoiceController {
  private subs: Array<{ remove: () => void }> = [];

  constructor(private emit: (e: VoiceEvent) => void) {
    const on = ExpoSpeechRecognitionModule.addListener.bind(ExpoSpeechRecognitionModule) as
      (name: string, fn: (e: any) => void) => { remove: () => void }; // eslint-disable-line @typescript-eslint/no-explicit-any
    this.subs.push(
      on('start', () => this.emit({ kind: 'start' })),
      on('result', (e: { isFinal: boolean; results: Array<{ transcript: string }> }) => {
        const text = e.results?.[0]?.transcript ?? '';
        if (text) this.emit({ kind: 'result', text, isFinal: !!e.isFinal });
      }),
      on('error', (e: { error: string; message?: string }) => this.emit({ kind: 'error', error: e.error, message: e.message })),
      on('end', () => this.emit({ kind: 'end' })),
    );
  }

  async handle(command: VoiceCommand) {
    try {
      if (command.cmd === 'stop') { ExpoSpeechRecognitionModule.stop(); return; }
      let perm = await ExpoSpeechRecognitionModule.getPermissionsAsync();
      if (!perm.granted) perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!perm.granted) {
        // Blocked for good ("don't ask again"): open the app's settings to allow it
        if (perm.canAskAgain === false) Linking.openSettings().catch(() => {});
        this.emit({ kind: 'error', error: 'not-allowed', message: 'Microphone permission was denied' });
        this.emit({ kind: 'end' });
        return;
      }
      ExpoSpeechRecognitionModule.start({
        lang: command.lang || 'en-IN',
        interimResults: true,
        continuous: false,
        maxAlternatives: 1,
      });
    } catch (err) {
      this.emit({ kind: 'error', error: 'audio-capture', message: err instanceof Error ? err.message : 'Voice search failed' });
      this.emit({ kind: 'end' });
    }
  }

  destroy() {
    this.subs.forEach(s => { try { s.remove(); } catch { /* ignore */ } });
    try { ExpoSpeechRecognitionModule.abort(); } catch { /* ignore */ }
  }
}

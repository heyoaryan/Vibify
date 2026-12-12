import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Mic, MicOff, RotateCcw, X } from 'lucide-react';
import { Portal } from './Portal';
import { hasNativeVoice, NativeSpeechRecognition } from '../nativeVoice';

/* Minimal Web Speech API surface (browser or the app's native recogniser). */
type Alt = { transcript: string; confidence?: number };
type ResultList = ArrayLike<ArrayLike<Alt> & { isFinal: boolean }>;
type Recognizer = {
  continuous: boolean; interimResults: boolean; lang: string;
  onresult: ((e: { results: ResultList }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort?(): void;
};
type RecognizerCtor = new () => Recognizer;

declare global {
  interface Window {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  }
}

/** Browser speech recognition, or the app's own one inside the Vibify app. */
export function getSpeechCtor(): RecognizerCtor | undefined {
  // In the app always use the native recogniser: the Android WebView exposes
  // webkitSpeechRecognition but never gets the microphone ("permission denied").
  if (hasNativeVoice()) return NativeSpeechRecognition as unknown as RecognizerCtor;
  if (window.ReactNativeWebView) return undefined;
  return (window.SpeechRecognition || window.webkitSpeechRecognition) as RecognizerCtor | undefined;
}

type Phase = 'listening' | 'done' | 'error';

const ERRORS: Record<string, string> = {
  'not-allowed': 'Microphone access is off. Allow the microphone for Vibify and try again.',
  'permission-denied': 'Microphone access is off. Allow the microphone for Vibify and try again.',
  'service-not-allowed': 'Microphone access is off. Allow the microphone for Vibify and try again.',
  'no-speech': "Didn't catch that. Try saying a song name or singing a line.",
  'speech-timeout': "Didn't catch that. Try saying a song name or singing a line.",
  'no-match': "Didn't catch that. Try saying a song name or singing a line.",
  network: 'No internet connection. Check your connection and try again.',
  'audio-capture': "Couldn't use the microphone. Is another app using it?",
};

/**
 * Full-screen voice search. Listens, shows what it hears live, and hands the
 * final words to `onResult` — then closes. Search runs from there.
 */
export function VoiceSearch({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>('listening');
  const [heard, setHeard] = useState('');
  const [error, setError] = useState('');
  const recRef = useRef<Recognizer | null>(null);
  const doneRef = useRef(false);
  const heardRef = useRef('');

  const stopRec = () => {
    const r = recRef.current;
    recRef.current = null;
    if (r) { r.onresult = null; r.onerror = null; r.onend = null; try { r.stop(); } catch { /* ignore */ } }
  };

  const finish = useCallback((text: string) => {
    if (doneRef.current) return;
    const clean = text.replace(/[.,!?।]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!clean) { setPhase('error'); setError(ERRORS['no-speech']); return; }
    doneRef.current = true;
    stopRec();
    setHeard(clean);
    setPhase('done');
    setTimeout(() => onResult(clean), 450);
  }, [onResult]);

  const start = useCallback(() => {
    const Ctor = getSpeechCtor();
    if (!Ctor) { setPhase('error'); setError('Voice search is not available on this device.'); return; }
    stopRec();
    doneRef.current = false;
    heardRef.current = '';
    setHeard('');
    setError('');
    setPhase('listening');

    const rec = new Ctor();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = 'en-IN';
    rec.onresult = (e) => {
      let text = '', final = false;
      for (let i = 0; i < e.results.length; i++) {
        text += (e.results[i][0]?.transcript ?? '') + ' ';
        if (e.results[i].isFinal) final = true;
      }
      text = text.trim();
      if (text) { heardRef.current = text; setHeard(text); }
      if (final) finish(text);
    };
    rec.onerror = (e) => {
      if (doneRef.current || recRef.current !== rec) return;
      // something was heard before the error (e.g. a pause) → use it
      if (heardRef.current && e.error !== 'not-allowed' && e.error !== 'permission-denied') { finish(heardRef.current); return; }
      recRef.current = null;
      setPhase('error');
      setError(ERRORS[e.error] ?? "Voice search didn't work. Please try again.");
    };
    rec.onend = () => {
      if (doneRef.current || recRef.current !== rec) return;
      recRef.current = null;
      if (heardRef.current) finish(heardRef.current);
      else { setPhase('error'); setError(ERRORS['no-speech']); }
    };
    recRef.current = rec;
    try { rec.start(); } catch { recRef.current = null; setPhase('error'); setError("Voice search couldn't start. Please try again."); }
  }, [finish]);

  useEffect(() => {
    start();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); stopRec(); };
  }, [start, onClose]);

  // Tap the orb while listening = "I'm done", use what was heard so far
  const onOrb = () => {
    if (phase === 'listening') { if (heardRef.current) finish(heardRef.current); else onClose(); }
    else if (phase === 'error') start();
  };

  // Show only the last words when singing a long line
  const words = heard.split(' ');
  const shown = words.length > 14 ? '… ' + words.slice(-14).join(' ') : heard;

  return (
    <Portal>
      <div className="fixed inset-0 z-[80] flex flex-col bg-ink-950 animate-fade-in" role="dialog" aria-label="Voice search">
        {/* soft brand glow */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-brand-500/15 via-brand-500/5 to-transparent" />

        <div className="relative flex shrink-0 justify-end p-4" style={{ paddingTop: 'max(16px, env(safe-area-inset-top))' }}>
          <button onClick={onClose} aria-label="Close voice search"
            className="grid h-11 w-11 place-items-center rounded-full bg-white/[0.08] text-white/80 transition hover:bg-white/15 active:scale-95">
            <X size={20} />
          </button>
        </div>

        <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center px-8 pb-10 text-center">
          {/* What was heard */}
          <div className="flex min-h-[7.5rem] w-full max-w-lg items-end justify-center">
            {heard ? (
              <p key={phase} className="font-display text-[26px] font-bold leading-snug text-white sm:text-3xl">
                {shown}
              </p>
            ) : phase === 'listening' ? (
              <p className="font-display text-[26px] font-bold leading-snug text-white/35 sm:text-3xl">
                Say a song or artist,<br />or sing a few lines
              </p>
            ) : null}
          </div>

          {/* Orb */}
          <button onClick={onOrb} aria-label={phase === 'error' ? 'Try again' : 'Done'}
            className="relative mt-14 grid h-28 w-28 place-items-center rounded-full transition-transform active:scale-95">
            {phase === 'listening' && (
              <>
                <span aria-hidden className="vs-ring absolute inset-0 rounded-full bg-brand-400/25" />
                <span aria-hidden className="vs-ring absolute inset-0 rounded-full bg-brand-400/20" style={{ animationDelay: '0.6s' }} />
                <span aria-hidden className="vs-ring absolute inset-0 rounded-full bg-brand-400/15" style={{ animationDelay: '1.2s' }} />
              </>
            )}
            <span className={`relative grid h-full w-full place-items-center rounded-full shadow-[0_12px_40px_-8px_rgba(10,168,149,0.7)] transition-colors duration-300
              ${phase === 'error' ? 'bg-white/10 shadow-none' : 'bg-gradient-to-br from-brand-300 to-brand-500'}`}>
              {phase === 'done' ? <Check size={44} strokeWidth={2.6} className="text-ink-950 animate-scale-in" />
                : phase === 'error' ? <RotateCcw size={36} className="text-white" />
                : <Mic size={44} strokeWidth={2.2} className="text-ink-950" />}
            </span>
          </button>

          {/* Status */}
          <div className="mt-8 min-h-[3rem] max-w-sm">
            {phase === 'listening' && (
              <p className="text-sm font-semibold text-white/55">{heard ? 'Listening… tap the mic when you’re done' : 'Listening…'}</p>
            )}
            {phase === 'done' && <p className="text-sm font-semibold text-brand-300">Searching…</p>}
            {phase === 'error' && (
              <div className="flex flex-col items-center gap-1.5">
                <MicOff size={18} className="mb-1 text-red-300" />
                <p className="text-sm font-semibold leading-relaxed text-white/80">{error}</p>
                <p className="text-xs text-white/40">Tap to try again</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
}

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Loader2, Mail } from 'lucide-react';
import { signInWithGoogle, signInWithEmail, signUpWithEmail, takeAuthError } from '../auth';
import { TermsModal, PrivacyModal } from '../components/LegalModal';
import { VibifyLogo } from '../components/VibifyLogo';

type Step = 'landing' | 'signin' | 'signup';

// ─── Google "G" logo ──────────────────────────────────────────────────────────

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.18 1.48-4.97 2.31-8.16 2.31-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
    </svg>
  );
}

// ─── Inline error message ─────────────────────────────────────────────────────

function FieldError({ msg }: { msg: string }) {
  if (!msg) return null;
  return (
    <p role="alert" className="mt-1.5 text-xs text-red-400">{msg}</p>
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

interface LoginViewProps {
  /** Called after a successful sign-in so the parent can dismiss the view.
   *  With Supabase the session is set via onAuthStateChange, so the parent
   *  can also just watch useIsLoggedIn() — this prop is kept for compat. */
  onLogin?: () => void;
}

export function LoginView({ onLogin }: LoginViewProps) {
  const [step, setStep] = useState<Step>('landing');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const unmounted = useRef(false);

  useEffect(() => {
    // Error coming back from a Google redirect (web) or the native app
    const e = takeAuthError();
    if (e) setError(e);
    const id = setInterval(() => {
      const err = takeAuthError();
      if (err && !unmounted.current) { setError(err); setGoogleLoading(false); }
    }, 500);
    return () => { unmounted.current = true; clearInterval(id); };
  }, []);

  const handleGoogleSignIn = async () => {
    setError('');
    setGoogleLoading(true);
    const { error: err } = await signInWithGoogle();
    if (err && !unmounted.current) { setError(err); setGoogleLoading(false); }
    // In the app the system browser opens; re-enable the button if the user comes back without signing in
    setTimeout(() => { if (!unmounted.current) setGoogleLoading(false); }, 8000);
  };

  const handleEmailSubmit = async () => {
    if (loading) return;
    setError('');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Enter a valid email address'); return; }
    if (password.length < 8) { setError('Password must be at least 8 characters'); return; }
    setLoading(true);
    const { error: err } = step === 'signup'
      ? await signUpWithEmail(name.trim(), email.trim(), password)
      : await signInWithEmail(email.trim(), password);
    if (unmounted.current) return;
    setLoading(false);
    if (err) setError(err);
    else onLogin?.();
  };

  const goTo = (next: Step) => { setStep(next); setError(''); };

  const inputCls = `w-full rounded-xl border border-white/[0.1] bg-white/[0.05]
    px-4 py-3 text-sm text-ink-50 placeholder-ink-500 outline-none
    ring-brand-500/60 transition focus:ring-2`;

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-ink-950 px-5 py-10">

      {/* Ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-30"
        style={{
          background:
            'radial-gradient(ellipse 70% 50% at 50% 0%, rgba(10,168,149,0.25) 0%, transparent 70%)',
        }}
      />

      <div className="relative w-full max-w-sm animate-fade-up">

        {/* Brand */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex justify-center">
            <VibifyLogo
              size={80}
              className="drop-shadow-[0_0_32px_rgba(10,220,180,0.55)]"
            />
          </div>
          <h1 className="font-display text-2xl font-bold text-ink-50">Vibify</h1>
          <p className="mt-1 text-sm text-ink-400">Your music, everywhere</p>
        </div>

        {/* Card */}
        <div className="rounded-3xl border border-white/[0.08] bg-ink-900/70 p-6 shadow-card backdrop-blur-xl">

          {/* ── LANDING ── */}
          {step === 'landing' && (
            <div className="space-y-3">
              <h2 className="mb-5 font-display text-lg font-semibold text-ink-50">
                Sign in or create account
              </h2>

              {/* Google */}
              <button
                onClick={handleGoogleSignIn}
                disabled={googleLoading}
                className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.1]
                  bg-white/[0.05] px-4 py-3.5 text-sm font-semibold text-ink-50
                  transition hover:bg-white/[0.09] active:scale-[0.98]
                  disabled:cursor-not-allowed disabled:opacity-60"
              >
                {googleLoading ? (
                  <Loader2 size={18} className="animate-spin text-ink-400" />
                ) : (
                  <GoogleIcon />
                )}
                <span>Continue with Google</span>
                <ChevronRight size={16} className="ml-auto text-ink-500" />
              </button>

              {/* Divider */}
              <div className="flex items-center gap-3 py-1">
                <div className="h-px flex-1 bg-white/[0.07]" />
                <span className="text-xs text-ink-500">or</span>
                <div className="h-px flex-1 bg-white/[0.07]" />
              </div>

              {/* Email */}
              <button
                onClick={() => goTo('signin')}
                className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.1]
                  bg-white/[0.05] px-4 py-3.5 text-sm font-semibold text-ink-50
                  transition hover:bg-white/[0.09] active:scale-[0.98]"
              >
                <Mail size={18} className="text-brand-300" />
                <span>Continue with email</span>
                <ChevronRight size={16} className="ml-auto text-ink-500" />
              </button>

              <FieldError msg={error} />

              <p className="pt-2 text-center text-[11px] leading-relaxed text-ink-500">
                By continuing you agree to our{' '}
                <button
                  onClick={() => setShowTerms(true)}
                  className="text-ink-300 underline underline-offset-2 transition hover:text-ink-100"
                >
                  Terms
                </button>
                {' & '}
                <button
                  onClick={() => setShowPrivacy(true)}
                  className="text-ink-300 underline underline-offset-2 transition hover:text-ink-100"
                >
                  Privacy Policy
                </button>
              </p>
            </div>
          )}

          {/* ── EMAIL SIGN IN / SIGN UP ── */}
          {(step === 'signin' || step === 'signup') && (
            <form
              className="space-y-4"
              onSubmit={(e) => { e.preventDefault(); handleEmailSubmit(); }}
            >
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => goTo('landing')}
                  aria-label="Back"
                  className="grid h-8 w-8 place-items-center rounded-full bg-white/[0.06]
                    text-ink-400 transition hover:bg-white/[0.1]"
                >
                  <ArrowLeft size={15} />
                </button>
                <h2 className="font-display text-lg font-semibold text-ink-50">
                  {step === 'signup' ? 'Create your account' : 'Sign in with email'}
                </h2>
              </div>

              {step === 'signup' && (
                <div>
                  <label htmlFor="name-input" className="mb-1.5 block text-xs font-medium text-ink-400">Name</label>
                  <input id="name-input" type="text" autoComplete="name" placeholder="Your name"
                    value={name} onChange={(e) => { setName(e.target.value); setError(''); }}
                    className={inputCls} />
                </div>
              )}

              <div>
                <label htmlFor="email-input" className="mb-1.5 block text-xs font-medium text-ink-400">Email</label>
                <input id="email-input" type="email" inputMode="email" autoComplete="email" autoFocus
                  autoCapitalize="none" placeholder="you@example.com"
                  value={email} onChange={(e) => { setEmail(e.target.value); setError(''); }}
                  className={inputCls} />
              </div>

              <div>
                <label htmlFor="password-input" className="mb-1.5 block text-xs font-medium text-ink-400">Password</label>
                <input id="password-input" type="password"
                  autoComplete={step === 'signup' ? 'new-password' : 'current-password'}
                  placeholder={step === 'signup' ? 'At least 8 characters' : 'Your password'}
                  value={password} onChange={(e) => { setPassword(e.target.value); setError(''); }}
                  className={inputCls} />
                <FieldError msg={error} />
              </div>

              <button
                type="submit"
                disabled={loading || !email.trim() || !password}
                className="flex w-full items-center justify-center gap-2 rounded-2xl
                  bg-brand-500 px-4 py-3 text-sm font-semibold text-ink-950
                  transition hover:bg-brand-400 active:scale-[0.98]
                  disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading && <Loader2 size={15} className="animate-spin" />}
                {step === 'signup' ? (loading ? 'Creating account…' : 'Create account') : (loading ? 'Signing in…' : 'Sign in')}
              </button>

              <p className="text-center text-xs text-ink-500">
                {step === 'signup' ? 'Already have an account? ' : 'New to Vibify? '}
                <button
                  type="button"
                  onClick={() => goTo(step === 'signup' ? 'signin' : 'signup')}
                  className="font-semibold text-brand-300 underline underline-offset-2 transition hover:text-brand-200"
                >
                  {step === 'signup' ? 'Sign in' : 'Create an account'}
                </button>
              </p>
            </form>
          )}

        </div>
      </div>

      {/* Legal modals */}
      {showTerms && <TermsModal onClose={() => setShowTerms(false)} />}
      {showPrivacy && <PrivacyModal onClose={() => setShowPrivacy(false)} />}
    </div>
  );
}

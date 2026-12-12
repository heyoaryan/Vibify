import { useEffect, useRef } from 'react';
import { Check, FileText, ShieldCheck, X } from 'lucide-react';
import { Portal } from './Portal';

type Section = { title: string; body: Array<string | string[]> };
type Doc = {
  title: string;
  updated: string;
  icon: typeof FileText;
  hue: number;
  summary: string[];
  sections: Section[];
};

const TERMS: Doc = {
  title: 'Terms of Service',
  updated: 'December 2026',
  icon: FileText,
  hue: 215,
  summary: [
    'Use Vibify for personal listening, in line with the law.',
    'Music is streamed from third-party catalogues; we don’t own the songs.',
    'Keep your account secure — you’re responsible for what happens on it.',
    'The service is offered as is and may change over time.',
  ],
  sections: [
    { title: 'Acceptance', body: ['By accessing or using Vibify ("the Service") you agree to these Terms. If you do not agree, please do not use the Service.'] },
    { title: 'The Service', body: ['Vibify lets you discover, play and organise music, create playlists and listen together in rooms. Features and available content may change without notice.'] },
    { title: 'Eligibility', body: ['You must be at least 13 years old to use Vibify. If you are under 18, use it with a parent’s or guardian’s permission.'] },
    { title: 'Your account', body: ['Keep your password and sign-in details safe. You are responsible for activity on your account. You can sign out of every device, or delete your account, from Settings.'] },
    { title: 'Acceptable use', body: ['You agree not to:', ['Use the Service for anything unlawful', 'Scrape, overload or abuse the Service or its APIs', 'Upload or spread malicious code', 'Impersonate another person', 'Use rooms to harass other listeners']] },
    { title: 'Content & ownership', body: ['Songs, artwork and lyrics belong to their respective owners and are provided through third-party sources. Vibify’s design, branding and code may not be copied without permission.'] },
    { title: 'No warranty', body: ['The Service is provided without warranties of any kind. We don’t guarantee uninterrupted availability or that every song, lyric or recommendation will be accurate.'] },
    { title: 'Liability', body: ['To the extent allowed by law, Vibify is not liable for indirect or consequential losses arising from your use of the Service.'] },
    { title: 'Changes', body: ['We may update these Terms. Continuing to use Vibify after an update means you accept the new Terms.'] },
    { title: 'Contact', body: ['Questions about these Terms? Reach us through the app’s official channels.'] },
  ],
};

const PRIVACY: Doc = {
  title: 'Privacy Policy',
  updated: 'December 2026',
  icon: ShieldCheck,
  hue: 160,
  summary: [
    'We store only what’s needed to run your account and sync your library.',
    'Data travels over HTTPS and is encrypted at rest by our database host.',
    'We never sell your data or share it with advertisers.',
    'You can delete your account and all its data anytime from Settings.',
  ],
  sections: [
    { title: 'What we collect', body: [[
      'Account: your name, email, and profile photo (Google sign-in) or a securely hashed password (email sign-up).',
      'Library: liked songs, playlists, recently played songs and total listening time, so they sync across devices.',
      'Rooms: the rooms you create or join, their queue and who is listening.',
      'Technical: standard server logs (such as IP address and browser) kept briefly by our hosting provider for security and reliability.',
    ]] },
    { title: 'How we use it', body: [['Sign you in and keep you signed in', 'Show your library, history and stats on every device', 'Recommend music based on what you play and like', 'Keep listening rooms in sync', 'Fix bugs and keep the service secure']] },
    { title: 'Where it’s stored', body: ['Your account and library live in a managed PostgreSQL database (Neon). The app is served by Vercel. Connections use HTTPS, and data is encrypted at rest by these providers. A copy of your library is also kept in your browser so the app opens instantly.'] },
    { title: 'Music & third parties', body: ['Songs, artwork and lyrics come from third-party catalogues (JioSaavn, LRCLIB, lyrics.ovh, Jamendo). When you play or search, those services receive the request needed to deliver the content. Google receives your sign-in request if you use Google sign-in.'] },
    { title: 'Browser storage', body: ['We use your browser’s local storage for your session, preferences (like volume and audio quality), recent searches and an offline copy of your library. We don’t use advertising or tracking cookies.'] },
    { title: 'Sharing', body: ['We don’t sell or rent your personal data, and we don’t share it for advertising. We only disclose data if the law requires it.'] },
    { title: 'Your choices', body: [['Edit your name from your profile', 'Clear search history and cached data from Settings', 'Sign out of every device from Settings', 'Delete your account — this permanently removes your account, library, playlists and history']] },
    { title: 'Children', body: ['Vibify is not meant for children under 13, and we don’t knowingly collect their data.'] },
    { title: 'Changes', body: ['If we change this policy in a meaningful way, we’ll let you know in the app.'] },
    { title: 'Contact', body: ['For privacy requests, reach us through the app’s official channels.'] },
  ],
};

function LegalSheet({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const Icon = doc.icon;

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    document.addEventListener('keydown', h, true);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', h, true); document.body.style.overflow = prev; };
  }, [onClose]);

  const jump = (i: number) => {
    const box = scrollRef.current;
    const el = box?.querySelector<HTMLElement>(`[data-section="${i}"]`);
    if (box && el) box.scrollTo({ top: el.offsetTop - 12, behavior: 'smooth' });
  };

  return (
    <Portal>
    <div className="fixed inset-0 z-[95] flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={doc.title}>
      <div className="absolute inset-0 bg-black/65 backdrop-blur-sm animate-fade-in" onClick={onClose} />
      <div className="relative z-10 flex h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[28px] border border-white/10 bg-ink-950 shadow-2xl animate-sheet-up sm:h-[86vh] sm:rounded-[28px] sm:animate-sheet-in">
        {/* Header */}
        <div className="relative shrink-0 overflow-hidden border-b border-white/[0.06] px-5 pb-4 pt-4 sm:px-7 sm:pt-6">
          <div aria-hidden className="absolute -right-16 -top-20 h-56 w-56 rounded-full opacity-30 blur-3xl" style={{ background: `hsl(${doc.hue} 70% 45%)` }} />
          <div className="relative mx-auto mb-3 h-[5px] w-10 rounded-full bg-white/20 sm:hidden" />
          <div className="relative flex items-start gap-4">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-white shadow-lg"
              style={{ background: `linear-gradient(135deg, hsl(${doc.hue} 65% 42%), hsl(${(doc.hue + 35) % 360} 60% 26%))` }}>
              <Icon size={22} />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-xl font-bold text-white sm:text-2xl">{doc.title}</h2>
              <p className="mt-0.5 text-xs text-ink-400">Vibify · Last updated {doc.updated}</p>
            </div>
            <button onClick={onClose} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/[0.08] text-ink-200 transition hover:bg-white/[0.14]">
              <X size={17} />
            </button>
          </div>
          {/* Section chips */}
          <div className="no-scrollbar relative -mx-5 mt-4 flex gap-2 overflow-x-auto px-5 sm:-mx-7 sm:px-7">
            {doc.sections.map((s, i) => (
              <button key={s.title} onClick={() => jump(i)}
                className="shrink-0 rounded-full bg-white/[0.06] px-3 py-1.5 text-xs font-semibold text-ink-200 transition hover:bg-white/[0.12]">
                {i + 1}. {s.title}
              </button>
            ))}
          </div>
        </div>

        {/* Body */}
        <div ref={scrollRef} className="no-scrollbar relative min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-5 sm:px-7">
          <section className="rounded-2xl border p-4 sm:p-5" style={{ borderColor: `hsl(${doc.hue} 60% 45% / 0.25)`, background: `hsl(${doc.hue} 60% 45% / 0.08)` }}>
            <p className="text-xs font-bold uppercase tracking-wider" style={{ color: `hsl(${doc.hue} 70% 70%)` }}>In short</p>
            <ul className="mt-2.5 space-y-2">
              {doc.summary.map(line => (
                <li key={line} className="flex gap-2.5 text-sm leading-relaxed text-ink-100">
                  <Check size={16} className="mt-0.5 shrink-0" style={{ color: `hsl(${doc.hue} 70% 65%)` }} /> {line}
                </li>
              ))}
            </ul>
          </section>

          {doc.sections.map((s, i) => (
            <section key={s.title} data-section={i} className="rounded-2xl border border-white/[0.06] bg-white/[0.025] p-4 sm:p-5">
              <h3 className="flex items-center gap-3 font-display text-base font-bold text-ink-50">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white/[0.07] text-xs font-bold tabular-nums text-ink-200">{i + 1}</span>
                {s.title}
              </h3>
              <div className="mt-2.5 space-y-2 pl-10 text-sm leading-relaxed text-ink-300">
                {s.body.map((part, j) => typeof part === 'string'
                  ? <p key={j}>{part}</p>
                  : (
                    <ul key={j} className="space-y-1.5">
                      {part.map(item => (
                        <li key={item} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-ink-400" />{item}</li>
                      ))}
                    </ul>
                  ))}
              </div>
            </section>
          ))}

          <p className="pb-2 pt-3 text-center text-xs text-ink-500">© {new Date().getFullYear()} Vibify · Made by Aryan Singh Thakur</p>
        </div>

        <div className="shrink-0 border-t border-white/[0.06] p-3 sm:p-4" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
          <button onClick={onClose} className="h-12 w-full rounded-2xl bg-white text-sm font-bold text-ink-950 transition hover:bg-ink-100 active:scale-[0.99]">
            Got it
          </button>
        </div>
      </div>
    </div>
    </Portal>
  );
}

export function TermsModal({ onClose }: { onClose: () => void }) {
  return <LegalSheet doc={TERMS} onClose={onClose} />;
}

export function PrivacyModal({ onClose }: { onClose: () => void }) {
  return <LegalSheet doc={PRIVACY} onClose={onClose} />;
}

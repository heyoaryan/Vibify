import {
  Bell, ChevronRight, FileText, Gauge, Headphones, History, Lock, LogOut, Music, Repeat2, Shield,
  Sparkles, Trash2, Wifi, Zap, MonitorSmartphone, UserX, Loader2,
} from 'lucide-react';
import { memo, useState } from 'react';
import { deleteAccount, signOut, signOutEverywhere, useCurrentUser } from '../auth';
import { useNav } from '../nav';
import { clearSearchCache } from '../searchCache';
import { clearLyricsCache } from '../lyricsApi';
import { toast } from '../toast';
import { TermsModal, PrivacyModal } from '../components/LegalModal';
import { useSettings, type AudioQuality } from '../settings';
import { NoticeModal } from '../components/NoticeModal';
import { VibifyLogo } from '../components/VibifyLogo';

// ── Reusable toggle switch ────────────────────────────────────────────────────
function Toggle({ enabled, onChange }: { enabled: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={enabled}
      onClick={() => onChange(!enabled)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full
        transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2
        focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-900
        ${enabled ? 'bg-brand-400' : 'bg-ink-600'}`}
    >
      <span
        className={`inline-block h-5 w-5 translate-y-0.5 rounded-full bg-white shadow
          transition-transform duration-200 ${enabled ? 'translate-x-5' : 'translate-x-0.5'}`}
      />
    </button>
  );
}

// ── Setting row ───────────────────────────────────────────────────────────────
function SettingRow({
  icon: Icon,
  label,
  description,
  right,
  hue = 210,
}: {
  icon: React.ElementType;
  label: string;
  description?: string;
  right: React.ReactNode;
  hue?: number;
}) {
  return (
    <div className="flex items-center gap-4 px-4 py-3.5">
      <div
        className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white"
        style={{ background: `linear-gradient(135deg, hsl(${hue} 60% 38%), hsl(${(hue + 30) % 360} 55% 28%))` }}
      >
        <Icon size={17} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink-50">{label}</p>
        {description && <p className="mt-0.5 text-xs text-ink-400">{description}</p>}
      </div>
      <div className="shrink-0">{right}</div>
    </div>
  );
}

// ── Section card ─────────────────────────────────────────────────────────────
function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-ink-400">{title}</h2>
      <div className="divide-y divide-white/5 overflow-hidden rounded-2xl border border-white/5 bg-white/[0.03] backdrop-blur-xl">
        {children}
      </div>
    </section>
  );
}

// ── Segmented control ─────────────────────────────────────────────────────────
function Segmented<T extends string | number>({ value, options, onChange }: {
  value: T; options: { v: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <div className="flex rounded-xl bg-black/30 p-1">
      {options.map(o => (
        <button key={String(o.v)} onClick={() => onChange(o.v)}
          className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition sm:text-sm ${
            value === o.v ? 'bg-white text-ink-950 shadow' : 'text-ink-300 hover:text-ink-50'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ── Main ─────────────────────────────────────────────────────────────────────
export const SettingsView = memo(function SettingsView() {
  const [settings, update] = useSettings();
  const user = useCurrentUser();
  const { navigate } = useNav();
  const [notifModal, setNotifModal] = useState(false);
  const [legal, setLegal] = useState<'terms' | 'privacy' | null>(null);
  const [confirm, setConfirm] = useState<'signout' | 'everywhere' | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Notifications require browser permission
  const handleNotifications = async (enabled: boolean) => {
    if (!enabled) { update({ notifications: false }); return; }
    if (!('Notification' in window)) { setNotifModal(true); return; }
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      update({ notifications: true });
      new Notification('Vibify', { body: 'Notifications enabled!', icon: '/icons/logo.png' });
    } else {
      update({ notifications: false });
      setNotifModal(true);
    }
  };

  const clearHistory = () => {
    try { localStorage.removeItem('vibify-recent-searches'); } catch { /* ignore */ }
    toast('Search history cleared');
  };
  const clearCache = async () => {
    await clearSearchCache().catch(() => {});
    clearLyricsCache();
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => k.startsWith('vibify')).map(k => caches.delete(k)));
    }
    toast('Cache cleared');
  };

  return (
    <div className="animate-fade-in mx-auto w-full max-w-3xl space-y-6 px-4 pb-12 lg:px-8">

      {/* ── Profile summary ── */}
      <button onClick={() => navigate({ name: 'account' })}
        className="flex w-full items-center gap-4 rounded-3xl border border-white/[0.06] bg-gradient-to-br from-brand-500/15 via-white/[0.03] to-transparent p-4 text-left transition hover:border-white/15 sm:p-5">
        {user.avatar
          ? <img src={user.avatar} alt="" referrerPolicy="no-referrer" className="h-14 w-14 rounded-full object-cover" />
          : <span className="grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-brand-400 to-accent-500 text-xl font-bold text-ink-950">{user.name.charAt(0).toUpperCase()}</span>}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-display text-lg font-bold text-ink-50">{user.name}</span>
          <span className="block truncate text-sm text-ink-400">{user.email}</span>
        </span>
        <span className="hidden text-xs font-semibold text-ink-300 sm:block">View profile</span>
        <ChevronRight size={18} className="text-ink-400" />
      </button>

      {/* ── Playback ── */}
      <SectionCard title="Playback">
        <div className="space-y-3 px-4 py-4">
          <div className="flex items-center gap-4">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white" style={{ background: 'linear-gradient(135deg, hsl(180 60% 38%), hsl(210 55% 28%))' }}><Headphones size={17} /></div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-ink-50">Audio quality</p>
              <p className="mt-0.5 text-xs text-ink-400">{settings.dataSaver ? 'Data saver is on — streaming at 96 kbps' : `Streaming at ${settings.audioQuality} kbps`}</p>
            </div>
          </div>
          <Segmented value={settings.audioQuality} onChange={(q: AudioQuality) => update({ audioQuality: q })}
            options={[{ v: '96', label: 'Normal' }, { v: '160', label: 'High' }, { v: '320', label: 'Very high' }]} />
        </div>
        <div className="space-y-3 px-4 py-4">
          <div className="flex items-center gap-4">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white" style={{ background: 'linear-gradient(135deg, hsl(210 60% 38%), hsl(240 55% 28%))' }}><Repeat2 size={17} /></div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-ink-50">Crossfade</p>
              <p className="mt-0.5 text-xs text-ink-400">{settings.crossfadeSecs === 0 ? 'Off — songs change instantly' : `${settings.crossfadeSecs}s blend between songs`}</p>
            </div>
            <span className="w-10 text-right text-sm font-semibold tabular-nums text-ink-100">{settings.crossfadeSecs}s</span>
          </div>
          <input type="range" min={0} max={12} step={1} value={settings.crossfadeSecs} aria-label="Crossfade seconds"
            onChange={(e) => update({ crossfadeSecs: Number(e.target.value) })}
            className="w-full accent-brand-400" />
        </div>
        <SettingRow icon={Zap} hue={260} label="Autoplay" description="Keep playing similar songs when the queue ends"
          right={<Toggle enabled={settings.autoPlay} onChange={v => update({ autoPlay: v })} />} />
        <SettingRow icon={Sparkles} hue={290} label="Sound enhancement" description="Richer bass and balanced loudness"
          right={<Toggle enabled={settings.audioEnhancement} onChange={v => update({ audioEnhancement: v })} />} />
      </SectionCard>

      {/* ── Data & storage ── */}
      <SectionCard title="Data & storage">
        <SettingRow icon={Wifi} hue={150} label="Data saver" description="Stream at 96 kbps to save mobile data"
          right={<Toggle enabled={settings.dataSaver} onChange={v => update({ dataSaver: v })} />} />
        <button onClick={clearHistory} className="w-full text-left transition hover:bg-white/[0.03]">
          <SettingRow icon={History} hue={30} label="Clear search history" description="Remove your recent searches from this device"
            right={<ChevronRight size={16} className="text-ink-500" />} />
        </button>
        <button onClick={clearCache} className="w-full text-left transition hover:bg-white/[0.03]">
          <SettingRow icon={Trash2} hue={0} label="Clear cache" description="Free up space used by saved searches and lyrics"
            right={<ChevronRight size={16} className="text-ink-500" />} />
        </button>
      </SectionCard>

      {/* ── Notifications ── */}
      <SectionCard title="Notifications">
        <SettingRow icon={Bell} hue={40} label="Push notifications" description="New releases and recommendations"
          right={<Toggle enabled={settings.notifications} onChange={handleNotifications} />} />
      </SectionCard>

      {/* ── Account ── */}
      <SectionCard title="Account">
        <button onClick={() => setConfirm('everywhere')} className="w-full text-left transition hover:bg-white/[0.03]">
          <SettingRow icon={MonitorSmartphone} hue={200} label="Sign out everywhere" description="Sign out on all your phones, tablets and browsers"
            right={<ChevronRight size={16} className="text-ink-500" />} />
        </button>
        <button onClick={() => setConfirm('signout')} className="w-full text-left transition hover:bg-red-500/[0.05]">
          <div className="flex items-center gap-4 px-4 py-3.5">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-red-500/15 text-red-300"><LogOut size={17} /></div>
            <p className="flex-1 text-sm font-semibold text-red-300">Sign out</p>
          </div>
        </button>
        <button onClick={() => { setDeleteText(''); setDeleteError(''); setDeleteOpen(true); }} className="w-full text-left transition hover:bg-red-500/[0.05]">
          <div className="flex items-center gap-4 px-4 py-3.5">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-red-500/15 text-red-300"><UserX size={17} /></div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-red-300">Delete account</p>
              <p className="mt-0.5 text-xs text-ink-400">Permanently remove your account and all its data</p>
            </div>
          </div>
        </button>
      </SectionCard>

      {/* ── Privacy & legal ── */}
      <SectionCard title="Privacy & legal">
        <div className="flex items-start gap-4 px-4 py-4">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white" style={{ background: 'linear-gradient(135deg, hsl(340 60% 38%), hsl(10 55% 28%))' }}><Shield size={17} /></div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-ink-50">Your data stays yours</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-400">
              Your library and listening history are sent over an encrypted connection (HTTPS) and stored in our database only to sync your account across devices. We don't sell your data or share it with advertisers.
            </p>
            <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-brand-300"><Lock size={12} /> Secure connection</p>
          </div>
        </div>
        <button onClick={() => setLegal('terms')} className="w-full text-left transition hover:bg-white/[0.03]">
          <SettingRow icon={FileText} hue={220} label="Terms of service" right={<ChevronRight size={16} className="text-ink-500" />} />
        </button>
        <button onClick={() => setLegal('privacy')} className="w-full text-left transition hover:bg-white/[0.03]">
          <SettingRow icon={Gauge} hue={160} label="Privacy policy" right={<ChevronRight size={16} className="text-ink-500" />} />
        </button>
      </SectionCard>

      {/* ── About ── */}
      <section className="flex flex-col items-center gap-3 rounded-3xl border border-white/[0.06] bg-white/[0.03] px-6 py-8 text-center">
        <VibifyLogo size={64} className="drop-shadow-[0_0_20px_rgba(10,168,149,0.5)]" />
        <div>
          <p className="font-display text-xl font-bold text-ink-50">Vibify</p>
          <p className="mt-0.5 text-xs text-ink-400">Version 2.0 · Music for every moment</p>
        </div>
        <p className="flex items-center gap-1.5 text-xs text-ink-400"><Music size={12} /> Made by Aryan Singh Thakur</p>
      </section>

      {/* Confirm sign-out */}
      <NoticeModal open={!!confirm} onClose={() => setConfirm(null)} title={confirm === 'everywhere' ? 'Sign out everywhere?' : 'Sign out?'} hideClose>
        <div className="space-y-4">
          <p className="text-sm text-ink-300">
            {confirm === 'everywhere'
              ? 'You will be signed out on every device, including this one. Your library stays saved to your account.'
              : 'Your liked songs, playlists and history stay saved to your account.'}
          </p>
          <div className="flex gap-2">
            <button
              onClick={async () => {
                const which = confirm;
                setConfirm(null);
                if (which === 'everywhere') {
                  const { error } = await signOutEverywhere();
                  if (error) toast(error);
                } else {
                  signOut();
                }
              }}
              className="flex-1 rounded-xl bg-red-500/20 px-4 py-2.5 text-sm font-semibold text-red-300 transition hover:bg-red-500/30">
              Sign out
            </button>
            <button onClick={() => setConfirm(null)} className="flex-1 rounded-xl bg-white/[0.07] px-4 py-2.5 text-sm font-semibold text-ink-200 transition hover:bg-white/[0.1]">
              Cancel
            </button>
          </div>
        </div>
      </NoticeModal>

      {/* Delete account */}
      <NoticeModal open={deleteOpen} onClose={() => !deleting && setDeleteOpen(false)} title="Delete your account?" hideClose>
        <form className="space-y-4" onSubmit={async (e) => {
          e.preventDefault();
          if (deleteText !== 'DELETE') return;
          setDeleting(true); setDeleteError('');
          const { error } = await deleteAccount();
          setDeleting(false);
          if (error) setDeleteError(error); else setDeleteOpen(false);
        }}>
          <p className="text-sm text-ink-300">
            This permanently deletes your account, liked songs, playlists, history and listening time. It can't be undone.
          </p>
          <label className="block text-xs font-medium text-ink-400">
            Type <span className="font-mono font-bold text-ink-100">DELETE</span> to confirm
            <input value={deleteText} onChange={(e) => setDeleteText(e.target.value)} autoCapitalize="characters" autoComplete="off"
              className="mt-1.5 h-11 w-full rounded-xl border border-white/10 bg-white/[0.05] px-3 font-mono text-sm text-ink-50 outline-none focus:border-red-400/60" />
          </label>
          {deleteError && <p className="text-xs text-red-300">{deleteError}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={deleteText !== 'DELETE' || deleting}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-red-500 px-4 py-2.5 text-sm font-semibold text-white transition disabled:opacity-40">
              {deleting && <Loader2 size={15} className="animate-spin" />} Delete forever
            </button>
            <button type="button" onClick={() => setDeleteOpen(false)} disabled={deleting}
              className="flex-1 rounded-xl bg-white/[0.07] px-4 py-2.5 text-sm font-semibold text-ink-200 transition hover:bg-white/[0.1]">
              Cancel
            </button>
          </div>
        </form>
      </NoticeModal>

      {/* Notification permission denied */}
      <NoticeModal open={notifModal} onClose={() => setNotifModal(false)} title="Notifications blocked">
        <p className="text-sm text-ink-300">
          Your browser has blocked notifications for this site. Allow notifications for Vibify in your browser settings, then try again.
        </p>
      </NoticeModal>

      {legal === 'terms' && <TermsModal onClose={() => setLegal(null)} />}
      {legal === 'privacy' && <PrivacyModal onClose={() => setLegal(null)} />}
    </div>
  );
});

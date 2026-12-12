import { Home, Library, ListMusic, Search, Users } from 'lucide-react';
import { memo } from 'react';
import { useNav } from '../nav';
import { useRoom } from '../room';
import type { NavSection } from '../types';

const navItems: { id: NavSection; label: string; icon: typeof Home }[] = [
  { id: 'home',      label: 'Home',      icon: Home },
  { id: 'search',    label: 'Search',    icon: Search },
  { id: 'library',   label: 'Library',   icon: Library },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'room',      label: 'Room',      icon: Users },
];

/** Phone / tablet tab bar — clean Material-style: tinted pill behind the active icon. */
export const BottomNav = memo(function BottomNav() {
  const { view, navigate } = useNav();
  const { roomState } = useRoom();

  const activeSection: NavSection =
    view.name === 'home' || view.name === 'search' || view.name === 'library' || view.name === 'playlists' || view.name === 'room'
      ? view.name
      : view.name === 'playlist' ? 'playlists'
      : view.name === 'collection' ? 'search'
      : 'home';

  return (
    <nav
      aria-label="Main"
      className="relative z-40 border-t border-white/[0.06] bg-ink-950/95 backdrop-blur-xl lg:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <div className="mx-auto flex max-w-xl items-stretch">
        {navItems.map(({ id, label, icon: Icon }) => {
          const active = activeSection === id;
          return (
            <button
              key={id}
              onClick={() => navigate({ name: id })}
              aria-label={label}
              aria-current={active ? 'page' : undefined}
              className="flex min-h-[56px] flex-1 flex-col items-center justify-center gap-1 pb-1.5 pt-2 active:opacity-70"
            >
              <span
                className={`grid h-8 w-14 place-items-center rounded-full transition-colors duration-300 ${
                  active ? 'bg-brand-400/15 text-brand-300' : 'text-ink-400'
                }`}
              >
                <span className="relative">
                  <Icon size={21} strokeWidth={active ? 2.4 : 1.9} />
                  {id === 'room' && roomState && (
                    <span className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-red-400 ring-2 ring-ink-950" aria-label="In a room" />
                  )}
                </span>
              </span>
              <span className={`text-[10.5px] font-semibold leading-none transition-colors duration-300 ${active ? 'text-ink-50' : 'text-ink-400'}`}>
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
});

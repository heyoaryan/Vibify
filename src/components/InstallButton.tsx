/**
 * Top-bar "Get the app" button — opens the platform-aware install popup.
 * Hidden inside the Vibify app.
 */
import { Download } from 'lucide-react';
import { isNativeApp } from '../native';
import { openInstallPrompt } from './InstallPrompt';

export { ANDROID_DOWNLOAD_URL } from './InstallPrompt';

export function InstallButton({ className = '' }: { className?: string }) {
  if (isNativeApp()) return null;
  return (
    <button
      onClick={openInstallPrompt}
      aria-label="Get the app"
      title="Get the app"
      className={`grid h-10 w-10 place-items-center rounded-full bg-brand-500/15 text-brand-300 transition hover:bg-brand-500/30 active:scale-95 ${className}`}
    >
      <Download size={17} aria-hidden="true" />
    </button>
  );
}

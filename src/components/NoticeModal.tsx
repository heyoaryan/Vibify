import React from 'react';
import { Portal } from './Portal';

export function NoticeModal({
  open,
  onClose,
  title,
  children,
  hideClose,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children?: React.ReactNode;
  hideClose?: boolean;
}) {
  if (!open) return null;
  return (
    <Portal>
    <div
      onClick={onClose}
      className="fixed inset-0 z-[96] flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        className="w-[92%] max-w-md rounded-3xl border border-white/10 bg-ink-900/95 p-6 shadow-2xl backdrop-blur-xl animate-sheet-in"
      >
        {title && <h3 className="mb-2 text-lg font-semibold text-ink-50">{title}</h3>}
        <div className="mb-4 text-sm text-ink-300">{children}</div>
        {!hideClose && (
          <div className="flex justify-end">
            <button
              onClick={onClose}
              className="rounded-md bg-white/[0.06] px-3 py-2 text-sm font-medium text-ink-100 hover:bg-white/[0.08]"
            >
              Close
            </button>
          </div>
        )}
      </div>
    </div>
    </Portal>
  );
}

export default NoticeModal;

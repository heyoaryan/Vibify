import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';

/**
 * Render overlays at the end of <body>, outside page containers. Pages animate
 * in (opacity) which creates a stacking context — modals rendered inside them
 * would otherwise sit underneath the sticky top bar.
 */
export function Portal({ children }: { children: ReactNode }) {
  if (typeof document === 'undefined') return null;
  return createPortal(children, document.body);
}

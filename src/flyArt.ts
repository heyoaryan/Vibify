/**
 * Shared-element "fly" for album art between the mini player and Now Playing.
 * A fixed-position copy of the artwork animates from one element's box to the
 * other's, while both originals are hidden, so the art looks like it moves.
 */

const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

function visibleEl(selector: string): HTMLElement | null {
  const all = Array.from(document.querySelectorAll<HTMLElement>(selector));
  return all.find(el => {
    const r = el.getBoundingClientRect();
    return r.width > 8 && r.height > 8;
  }) ?? null;
}

export const NP_ART = '[data-np-art]';
export const MINI_ART = '[data-mini-art]';

/** Animate art from `fromSel` to `toSel`. Resolves when done; false if not possible. */
export function flyArt(fromSel: string, toSel: string, duration = 440): Promise<boolean> {
  const from = visibleEl(fromSel);
  const to = visibleEl(toSel);
  const raw = from?.querySelector('img')?.currentSrc || to?.querySelector('img')?.currentSrc;
  // always fly the sharp 500×500 version (the mini player shows a 150×150 thumbnail)
  const src = raw?.replace(/\d{2,3}x\d{2,3}(?=[.-])/, '500x500');
  if (!from || !to || !src || typeof Element.prototype.animate !== 'function') return Promise.resolve(false);

  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  const fromRadius = parseFloat(getComputedStyle(from.querySelector('img')?.parentElement ?? from).borderTopLeftRadius) || 16;
  const toRadius = parseFloat(getComputedStyle(to.querySelector('img')?.parentElement ?? to).borderTopLeftRadius) || 8;

  const img = document.createElement('img');
  img.src = src;
  img.alt = '';
  Object.assign(img.style, {
    position: 'fixed', left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px`,
    objectFit: 'cover', zIndex: '300', pointerEvents: 'none', transformOrigin: 'top left',
    borderRadius: `${fromRadius}px`, boxShadow: '0 24px 60px rgba(0,0,0,0.55)', willChange: 'transform',
  } as CSSStyleDeclaration);
  document.body.appendChild(img);

  from.style.visibility = 'hidden';
  to.style.visibility = 'hidden';

  const sx = b.width / a.width;
  const sy = b.height / a.height;
  const anim = img.animate(
    [
      { transform: 'translate(0px, 0px) scale(1, 1)', borderRadius: `${fromRadius}px` },
      { transform: `translate(${b.left - a.left}px, ${b.top - a.top}px) scale(${sx}, ${sy})`, borderRadius: `${toRadius / sx}px` },
    ],
    { duration, easing: EASE, fill: 'forwards' },
  );

  return anim.finished.then(() => true, () => true).finally(() => {
    to.style.visibility = '';
    from.style.visibility = '';
    img.remove();
  });
}

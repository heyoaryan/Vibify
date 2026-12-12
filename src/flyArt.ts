/**
 * Shared-element "fly" for album art between the mini player and Now Playing.
 * A fixed-position copy of the artwork animates from one element's box to the
 * other's, while both originals are hidden, so the art looks like it moves.
 */

import { LITE } from './lite';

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

type Box = { left: number; top: number; width: number; height: number };

/** Remember where the visible art is now (to fly from it after the layout changes). */
export function snapshotArt(selector: string): { box: Box; src: string; radius: number } | null {
  const el = visibleEl(selector);
  const raw = el?.querySelector('img')?.currentSrc;
  if (!el || !raw) return null;
  const r = el.getBoundingClientRect();
  const radius = parseFloat(getComputedStyle(el.querySelector('img')?.parentElement ?? el).borderTopLeftRadius) || 16;
  return { box: { left: r.left, top: r.top, width: r.width, height: r.height }, src: raw.replace(/\d{2,3}x\d{2,3}(?=[.-])/, '500x500'), radius };
}

/** Fly a copy of the art from a remembered box to the element now matching `toSel`. */
export function flyFromBox(from: { box: Box; src: string; radius: number }, toSel: string, duration = 520): Promise<boolean> {
  const to = visibleEl(toSel);
  if (!to || typeof Element.prototype.animate !== 'function') return Promise.resolve(false);
  const b = to.getBoundingClientRect();
  const toRadius = parseFloat(getComputedStyle(to.querySelector('img')?.parentElement ?? to).borderTopLeftRadius) || 12;
  return animateBetween(from.box, b, from.src, from.radius, toRadius, [to], duration);
}

function animateBetween(a: Box, b: Box, src: string, fromRadius: number, toRadius: number, hide: HTMLElement[], duration: number): Promise<boolean> {
  const L = b.width >= a.width ? b : a; // lay out at the larger box: sharp, transform-only
  const at = (r: Box) => `translate(${r.left - L.left}px, ${r.top - L.top}px) scale(${r.width / L.width}, ${r.height / L.height})`;
  const img = document.createElement('img');
  img.src = src;
  img.alt = '';
  img.decoding = 'sync';
  Object.assign(img.style, {
    position: 'fixed', left: `${L.left}px`, top: `${L.top}px`, width: `${L.width}px`, height: `${L.height}px`,
    objectFit: 'cover', zIndex: '300', pointerEvents: 'none', transformOrigin: 'top left',
    borderRadius: `${L === b ? toRadius : fromRadius}px`,
    boxShadow: LITE ? 'none' : '0 24px 60px rgba(0,0,0,0.55)', willChange: 'transform',
  } as CSSStyleDeclaration);
  document.body.appendChild(img);
  hide.forEach(el => { el.style.visibility = 'hidden'; });
  const anim = img.animate([{ transform: at(a) }, { transform: at(b) }], { duration, easing: EASE, fill: 'forwards' });
  return anim.finished.then(() => true, () => true).finally(() => {
    hide.forEach(el => { el.style.visibility = ''; });
    img.remove();
  });
}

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

  // Laid out at the destination size and scaled with transform only (FLIP):
  // the image is drawn once, sharp, and the GPU just moves it — no per-frame
  // repaint (animating border-radius / a big shadow stuttered on phones).
  const big = b.width >= a.width ? b : a;           // always lay out at the larger box
  const L = big;
  const at = (r: DOMRect) =>
    `translate(${r.left - L.left}px, ${r.top - L.top}px) scale(${r.width / L.width}, ${r.height / L.height})`;
  const img = document.createElement('img');
  img.src = src;
  img.alt = '';
  img.decoding = 'sync';
  Object.assign(img.style, {
    position: 'fixed', left: `${L.left}px`, top: `${L.top}px`, width: `${L.width}px`, height: `${L.height}px`,
    objectFit: 'cover', zIndex: '300', pointerEvents: 'none', transformOrigin: 'top left',
    borderRadius: `${big === b ? toRadius : fromRadius}px`,
    boxShadow: LITE ? 'none' : '0 24px 60px rgba(0,0,0,0.55)', willChange: 'transform',
  } as CSSStyleDeclaration);
  document.body.appendChild(img);

  from.style.visibility = 'hidden';
  to.style.visibility = 'hidden';

  const anim = img.animate(
    [{ transform: at(a) }, { transform: at(b) }],
    { duration, easing: EASE, fill: 'forwards' },
  );

  return anim.finished.then(() => true, () => true).finally(() => {
    to.style.visibility = '';
    from.style.visibility = '';
    img.remove();
  });
}

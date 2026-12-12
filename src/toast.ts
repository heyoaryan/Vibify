/** Tiny global toast ("Added to queue", "Saved to Road trip"…). */
export function toast(message: string) {
  if (typeof document === 'undefined') return;
  const id = 'vibify-toast';
  document.getElementById(id)?.remove();
  const el = document.createElement('div');
  el.id = id;
  el.setAttribute('role', 'status');
  el.className =
    'fixed bottom-28 left-1/2 z-[120] -translate-x-1/2 rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-ink-950 shadow-2xl animate-fade-up lg:bottom-32';
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

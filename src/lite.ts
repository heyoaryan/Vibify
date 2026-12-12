/**
 * "Lite" rendering for phones where big GPU effects stutter — the Vibify app's
 * WebView and Android browsers. Full-screen blur filters, backdrop-filter and
 * animated filters are swapped for cheap look-alikes (see index.css and
 * BlurBg), so opening / closing Now Playing and scrolling stay smooth.
 */
export const LITE: boolean = typeof window !== 'undefined' && (
  !!window.ReactNativeWebView
  || !!window.VIBIFY_NATIVE
  || /Android|VibifyApp/i.test(navigator.userAgent)
);

if (LITE && typeof document !== 'undefined') document.documentElement.classList.add('lite');

/**
 * Inside the Vibify app the page must behave like an app, not a web page:
 * no pinch-zoom, no double-tap zoom, no zoom-in when an input gets focus.
 */
export const IN_APP: boolean = typeof window !== 'undefined' && (!!window.ReactNativeWebView || !!window.VIBIFY_NATIVE);

if (IN_APP && typeof document !== 'undefined') {
  const meta = document.querySelector('meta[name="viewport"]') ?? Object.assign(document.createElement('meta'), { name: 'viewport' });
  meta.setAttribute('content', 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover');
  if (!meta.parentNode) document.head.appendChild(meta);
  document.documentElement.classList.add('in-app');
  // iOS ignores user-scalable=no: block the pinch gesture itself
  document.addEventListener('gesturestart', e => e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
}

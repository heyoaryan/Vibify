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

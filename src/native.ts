/**
 * Bridge to the Vibify Expo app (Android / iOS).
 * When the website runs inside the app's WebView, `window.ReactNativeWebView`
 * exists and we can ask the native side to do things a WebView cannot,
 * e.g. Google sign-in (Google blocks OAuth inside embedded WebViews).
 */

type NativeMessage =
  | { type: 'google-signin'; url: string }
  | { type: 'open-url'; url: string }
  | { type: 'ready' };

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (msg: string) => void };
    /** Called by the native app with the result of a native sign-in */
    __vibifyNativeAuth?: (result: { token?: string; error?: string }) => void;
  }
}

export function isNativeApp(): boolean {
  return typeof window !== 'undefined' && !!window.ReactNativeWebView;
}

export function postToNative(msg: NativeMessage): boolean {
  if (!isNativeApp()) return false;
  window.ReactNativeWebView!.postMessage(JSON.stringify(msg));
  return true;
}

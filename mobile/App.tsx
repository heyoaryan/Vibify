/**
 * Vibify for Android & iOS.
 *
 * The app shows the deployed Vibify website full-screen, so web, Android and
 * iOS always run the same, latest version. Native side adds:
 *   • Google sign-in in the system browser (Google blocks it inside WebViews)
 *   • Android hardware back button → in-app back
 *   • Splash screen, safe areas, offline/retry screen
 *   • Background playback (iOS: UIBackgroundModes audio in app.config.ts)
 */
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Animated, BackHandler, Easing, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as WebBrowser from 'expo-web-browser';
import Constants from 'expo-constants';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';
import { NativeAudioController, type NativeAudioEvent, type WebAudioCommand } from './nativeAudio';
import { NativeVoiceController, voiceAvailable, type VoiceCommand, type VoiceEvent } from './nativeVoice';
import { useAppUpdates } from './appUpdates';

// A JavaScript error anywhere in the app shell (an audio / lock-screen event,
// a bridge message…) must never close the app: in a release build React
// Native's default handler kills the app on any uncaught error. Log it instead.
type ErrorHandler = (error: unknown, isFatal?: boolean) => void;
const errorUtils = (globalThis as { ErrorUtils?: { setGlobalHandler: (h: ErrorHandler) => void } }).ErrorUtils;
if (!__DEV__ && errorUtils) {
  errorUtils.setGlobalHandler((error, isFatal) => {
    console.warn('[vibify] uncaught error', isFatal ? '(fatal)' : '', error);
  });
}

SplashScreen.preventAutoHideAsync().catch(() => {});

const WEB_URL: string = (Constants.expoConfig?.extra?.webUrl as string | undefined) ?? 'https://music-vibify.vercel.app';
const WEB_ORIGIN = new URL(WEB_URL).origin;
const APP_VERSION = String(Constants.expoConfig?.version ?? '1');

/** Runs before the website's own scripts: tells it this app can play audio natively. */
const BOOT_JS = `window.VIBIFY_NATIVE = { audio: 1, voice: ${voiceAvailable() ? 1 : 0}, platform: ${JSON.stringify(Platform.OS)}, version: ${JSON.stringify(APP_VERSION)} }; true;`;
const AUTH_REDIRECT = 'vibify://auth';
const BG = '#05090c';
const BRAND = '#0aa895';

/** Hosts that may load inside the app; everything else opens in the browser. */
function isInternal(url: string): boolean {
  if (url.startsWith('about:') || url.startsWith('data:') || url.startsWith('blob:')) return true;
  try {
    return new URL(url).origin === WEB_ORIGIN;
  } catch {
    return false;
  }
}

/** Pull `vibify_token` / `vibify_auth_error` out of vibify://auth#… */
function parseAuthResult(url: string): { token?: string; error?: string } {
  const hash = url.includes('#') ? url.slice(url.indexOf('#') + 1) : url.split('?')[1] ?? '';
  const params = new URLSearchParams(hash);
  return {
    token: params.get('vibify_token') ?? undefined,
    error: params.get('vibify_auth_error') ?? undefined,
  };
}

export default function App() {
  const webRef = useRef<ComponentRef<typeof WebView>>(null);
  const canGoBackRef = useRef(false);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const audioRef = useRef<NativeAudioController | null>(null);
  const voiceRef = useRef<NativeVoiceController | null>(null);
  const { offer, accept, dismiss } = useAppUpdates(WEB_ORIGIN);

  // Voice search (Web Speech API is missing in WebViews)
  useEffect(() => {
    const ctrl = new NativeVoiceController((e: VoiceEvent) => {
      webRef.current?.injectJavaScript(`window.__vibifyNativeVoice && window.__vibifyNativeVoice(${JSON.stringify(e)}); true;`);
    });
    voiceRef.current = ctrl;
    return () => { ctrl.destroy(); voiceRef.current = null; };
  }, []);

  // Native audio engine (lock screen, notification controls, background playback)
  useEffect(() => {
    const ctrl = new NativeAudioController((e: NativeAudioEvent) => {
      try {
        webRef.current?.injectJavaScript(`try{window.__vibifyNativeAudio && window.__vibifyNativeAudio(${JSON.stringify(e)})}catch(e){} true;`);
      } catch { /* WebView gone (reloading) */ }
    });
    audioRef.current = ctrl;
    ctrl.init().catch(() => {});
    return () => { ctrl.destroy(); audioRef.current = null; };
  }, []);

  const hideSplash = useCallback(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  // Never leave the splash up forever (e.g. very slow network)
  useEffect(() => {
    const t = setTimeout(hideSplash, 6000);
    return () => clearTimeout(t);
  }, [hideSplash]);

  // Android back button → go back inside the website; exit only from the start
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBackRef.current && webRef.current) {
        webRef.current.goBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, []);

  const sendAuthToWeb = useCallback((result: { token?: string; error?: string }) => {
    const payload = JSON.stringify(result);
    webRef.current?.injectJavaScript(
      `window.__vibifyNativeAuth && window.__vibifyNativeAuth(${payload}); true;`,
    );
  }, []);

  const onMessage = useCallback(async (event: WebViewMessageEvent) => {
    let msg: { type?: string; url?: string } & Partial<WebAudioCommand>;
    try {
      msg = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }

    if (msg.type === 'audio' && msg.cmd) {
      try { audioRef.current?.handle(msg as unknown as WebAudioCommand); } catch { /* never crash on a bad message */ }
      return;
    }
    if (msg.type === 'voice' && msg.cmd) {
      voiceRef.current?.handle(msg as unknown as VoiceCommand).catch(() => {});
      return;
    }

    if (msg.type === 'google-signin' && msg.url?.startsWith(WEB_ORIGIN)) {
      try {
        const res = await WebBrowser.openAuthSessionAsync(msg.url, AUTH_REDIRECT);
        if (res.type === 'success') sendAuthToWeb(parseAuthResult(res.url));
        else sendAuthToWeb({ error: 'Google sign-in was cancelled' });
      } catch {
        sendAuthToWeb({ error: 'Could not open Google sign-in' });
      }
      return;
    }

    if (msg.type === 'open-url' && msg.url) {
      WebBrowser.openBrowserAsync(msg.url).catch(() => Linking.openURL(msg.url!));
    }
  }, [sendAuthToWeb]);

  const onShouldStart = useCallback((req: WebViewNavigation) => {
    if (isInternal(req.url)) return true;
    // Google sign-in started by a plain link → system browser flow
    if (req.url.startsWith('https://accounts.google.com')) return false;
    if (/^https?:/i.test(req.url)) {
      WebBrowser.openBrowserAsync(req.url).catch(() => {});
    } else {
      Linking.openURL(req.url).catch(() => {});
    }
    return false;
  }, []);

  const retry = () => {
    audioRef.current?.handle({ cmd: 'stop' });
    setFailed(false);
    setReloadKey(k => k + 1);
  };

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <SafeAreaView style={styles.root} edges={['top', 'bottom', 'left', 'right']}>
        {failed ? (
          <View style={styles.center}>
            <Text style={styles.title}>You're offline</Text>
            <Text style={styles.subtitle}>Check your internet connection and try again.</Text>
            <Pressable onPress={retry} style={({ pressed }) => [styles.button, pressed && { opacity: 0.8 }]}>
              <Text style={styles.buttonText}>Retry</Text>
            </Pressable>
          </View>
        ) : (
          <WebView
            key={reloadKey}
            ref={webRef}
            source={{ uri: WEB_URL }}
            style={styles.web}
            containerStyle={styles.web}
            originWhitelist={['https://*', 'http://*', 'about:*', 'data:*', 'blob:*']}
            applicationNameForUserAgent="VibifyApp/1.0"
            injectedJavaScriptBeforeContentLoaded={BOOT_JS}
            javaScriptEnabled
            domStorageEnabled
            cacheEnabled
            sharedCookiesEnabled
            mediaPlaybackRequiresUserAction={false}
            allowsInlineMediaPlayback
            allowsAirPlayForMediaPlayback
            allowsBackForwardNavigationGestures
            allowsLinkPreview={false}
            bounces={false}
            overScrollMode="never"
            contentInsetAdjustmentBehavior="never"
            setSupportMultipleWindows={false}
            textZoom={100}
            setBuiltInZoomControls={false}
            setDisplayZoomControls={false}
            pullToRefreshEnabled={false}
            startInLoadingState
            renderLoading={() => (
              <View style={[StyleSheet.absoluteFill, styles.center]}>
                <ActivityIndicator color={BRAND} size="large" />
              </View>
            )}
            onLoadEnd={hideSplash}
            onNavigationStateChange={(nav) => { canGoBackRef.current = nav.canGoBack; }}
            onShouldStartLoadWithRequest={onShouldStart}
            onMessage={onMessage}
            onError={() => { hideSplash(); setFailed(true); }}
            onHttpError={(e) => {
              if (e.nativeEvent.statusCode >= 500 && e.nativeEvent.url === WEB_URL) setFailed(true);
            }}
            onContentProcessDidTerminate={() => webRef.current?.reload()}
            onRenderProcessGone={() => setReloadKey(k => k + 1)}
            androidLayerType="hardware"
            nestedScrollEnabled
          />
        )}

        {/* Update available — slides up from the bottom */}
        {offer && <UpdateSheet offer={offer} onAccept={accept} onDismiss={dismiss} />}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

type Offer = NonNullable<ReturnType<typeof useAppUpdates>['offer']>;

/** Bottom sheet that slides up when an update is ready. */
function UpdateSheet({ offer, onAccept, onDismiss }: { offer: Offer; onAccept: () => void; onDismiss: () => void }) {
  const anim = useRef(new Animated.Value(0)).current;
  const busy = offer.kind === 'ota' && !!offer.busy;

  useEffect(() => {
    Animated.timing(anim, { toValue: 1, duration: 340, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [anim]);

  const close = () => {
    if (busy) return;
    Animated.timing(anim, { toValue: 0, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true })
      .start(() => onDismiss());
  };

  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [320, 0] });
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[StyleSheet.absoluteFill, styles.sheetBackdrop, { opacity: anim }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} />
      </Animated.View>
      <Animated.View style={[styles.sheet, { transform: [{ translateY }] }]}>
        <View style={styles.sheetHandle} />
        <View style={styles.sheetIcon}><Text style={styles.sheetIconText}>↑</Text></View>
        <Text style={styles.updateTitle}>
          {offer.kind === 'apk' ? `Vibify ${offer.version} is available` : 'A new update is ready'}
        </Text>
        <Text style={styles.updateText}>
          {offer.kind === 'apk'
            ? (offer.notes || 'Download the new version to get the latest features.')
            : offer.error || (busy ? 'Downloading… Vibify will restart in a moment.' : 'Get the latest fixes and features. It only takes a few seconds.')}
        </Text>
        <Pressable onPress={onAccept} disabled={busy}
          style={({ pressed }) => [styles.updateButton, pressed && { opacity: 0.85 }]}>
          {busy
            ? <ActivityIndicator color={BG} size="small" />
            : <Text style={styles.updateButtonText}>{offer.kind === 'apk' ? 'Download update' : 'Update now'}</Text>}
        </Pressable>
        {!busy && (
          <Pressable onPress={close} hitSlop={8} style={styles.updateLater}>
            <Text style={styles.updateLaterText}>Not now</Text>
          </Pressable>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  web: { flex: 1, backgroundColor: BG },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: BG, padding: 32 },
  title: { color: '#f2f6f7', fontSize: 20, fontWeight: '700' },
  subtitle: { color: '#8a9aa3', fontSize: 14, marginTop: 8, textAlign: 'center' },
  button: { marginTop: 24, backgroundColor: BRAND, paddingHorizontal: 28, paddingVertical: 12, borderRadius: 999 },
  buttonText: { color: BG, fontSize: 15, fontWeight: '700' },
  sheetBackdrop: { backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center',
    paddingHorizontal: 24, paddingTop: 10, paddingBottom: 22, borderTopLeftRadius: 28, borderTopRightRadius: 28,
    backgroundColor: '#0f1a1e', borderWidth: 1, borderBottomWidth: 0, borderColor: 'rgba(255,255,255,0.08)',
    elevation: 24,
  },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.18)', marginBottom: 18 },
  sheetIcon: {
    width: 56, height: 56, borderRadius: 18, backgroundColor: 'rgba(10,168,149,0.16)',
    alignItems: 'center', justifyContent: 'center', marginBottom: 14,
  },
  sheetIconText: { color: BRAND, fontSize: 26, fontWeight: '800' },
  updateTitle: { color: '#f2f6f7', fontSize: 19, fontWeight: '800', textAlign: 'center' },
  updateText: { color: '#8a9aa3', fontSize: 14, lineHeight: 20, marginTop: 6, textAlign: 'center', maxWidth: 320 },
  updateButton: {
    marginTop: 22, alignSelf: 'stretch', backgroundColor: BRAND, paddingVertical: 15, borderRadius: 999,
    alignItems: 'center', justifyContent: 'center', minHeight: 50,
  },
  updateButtonText: { color: BG, fontSize: 16, fontWeight: '800' },
  updateLater: { marginTop: 10, paddingVertical: 10, paddingHorizontal: 20 },
  updateLaterText: { color: '#8a9aa3', fontSize: 14, fontWeight: '600' },
});

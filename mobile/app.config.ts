import type { ExpoConfig } from 'expo/config';

/**
 * The website the app shows. Set VIBIFY_WEB_URL in eas.json (per build profile)
 * or in your shell for `npx expo start`. Must be the deployed Vercel URL, e.g.
 * https://music-vibify.vercel.app — the app loads it in a full-screen WebView, so the
 * website and the app always stay identical.
 */
const WEB_URL = (process.env.VIBIFY_WEB_URL ?? 'https://music-vibify.vercel.app').replace(/\/+$/, '');

const BG = '#05090c';

const config: ExpoConfig = {
  name: 'Vibify',
  slug: 'vibify',
  scheme: 'vibify',
  version: '1.2.1',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'dark',
  backgroundColor: BG,
  ios: {
    bundleIdentifier: 'com.veducore.vibify',
    buildNumber: '5',
    supportsTablet: true,
    infoPlist: {
      // Keep music playing with the screen locked / app in background
      UIBackgroundModes: ['audio'],
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: 'com.veducore.vibify',
    versionCode: 5,
    adaptiveIcon: {
      backgroundColor: BG,
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    permissions: ['android.permission.INTERNET', 'android.permission.WAKE_LOCK'],
    predictiveBackGestureEnabled: false,
  },
  web: {
    favicon: './assets/favicon.png',
  },
  // Over-the-air updates (eas update). Checked by the app itself, which asks the
  // user before downloading; an update applies to builds with the same version.
  runtimeVersion: { policy: 'appVersion' },
  updates: {
    url: 'https://u.expo.dev/8a87856f-ea77-4881-86de-0adf6592c13a',
    checkAutomatically: 'NEVER',
    fallbackToCacheTimeout: 0,
  },
  plugins: [
    'expo-web-browser',
    'expo-updates',
    // Voice search: asks for microphone (and on iOS speech recognition) permission
    ['expo-speech-recognition', {
      microphonePermission: 'Vibify uses the microphone so you can search for songs by voice.',
      speechRecognitionPermission: 'Vibify uses speech recognition to turn your voice into a song search.',
    }],
    // Native playback: media notification + lock-screen controls + background audio.
    // Microphone permission comes from voice search (expo-speech-recognition).
    ['expo-audio', { enableBackgroundPlayback: true, microphonePermission: 'Vibify uses the microphone so you can search for songs by voice.', recordAudioAndroid: false }],
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 180,
        resizeMode: 'contain',
        backgroundColor: BG,
        dark: { image: './assets/splash-icon.png', backgroundColor: BG },
      },
    ],
  ],
  owner: 'veducore',
  extra: {
    webUrl: WEB_URL,
    eas: { projectId: '8a87856f-ea77-4881-86de-0adf6592c13a' },
  },
};

export default config;

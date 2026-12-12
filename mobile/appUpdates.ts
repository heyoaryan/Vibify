/**
 * App updates.
 *
 * 1. Over-the-air (expo-updates): new app JavaScript published with
 *    `eas update` is detected on launch / when the app comes back to the
 *    foreground. The user taps "Update" → it downloads and the app restarts.
 * 2. New native build: the website publishes /app-version.json. If its
 *    versionCode is newer than this APK, the user is offered the download.
 *
 * The website itself (everything you see in the app) updates instantly on
 * every deploy — no app update needed for that.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import * as Updates from 'expo-updates';
import Constants from 'expo-constants';

export type UpdateOffer =
  | { kind: 'ota'; busy: boolean; error?: string }
  | { kind: 'apk'; version: string; versionCode: number; url: string; notes?: string };

type VersionFile = { versionCode: number; version: string; url: string; notes?: string };

const CHECK_EVERY_MS = 30 * 60 * 1000;

export function useAppUpdates(webOrigin: string) {
  const [offer, setOffer] = useState<UpdateOffer | null>(null);
  const dismissedRef = useRef<string | null>(null);
  const lastCheck = useRef(0);

  const check = useCallback(async () => {
    if (Date.now() - lastCheck.current < 60_000) return;
    lastCheck.current = Date.now();

    // 1. A new native build? (Android APK)
    if (Platform.OS === 'android') {
      try {
        const res = await fetch(`${webOrigin}/app-version.json`, { cache: 'no-store' });
        if (res.ok) {
          const v = (await res.json()) as VersionFile;
          const mine = Number(Constants.expoConfig?.android?.versionCode ?? 0);
          if (v.versionCode > mine && dismissedRef.current !== `apk:${v.versionCode}`) {
            setOffer({ kind: 'apk', version: v.version, versionCode: v.versionCode, url: v.url, notes: v.notes });
            return;
          }
        }
      } catch { /* offline */ }
    }

    // 2. An over-the-air update for this build?
    if (!Updates.isEnabled || __DEV__) return;
    try {
      const r = await Updates.checkForUpdateAsync();
      if (r.isAvailable && dismissedRef.current !== 'ota') setOffer({ kind: 'ota', busy: false });
    } catch { /* offline / no update server */ }
  }, [webOrigin]);

  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', s => { if (s === 'active') check(); });
    const t = setInterval(check, CHECK_EVERY_MS);
    return () => { sub.remove(); clearInterval(t); };
  }, [check]);

  const accept = useCallback(async () => {
    if (!offer) return;
    if (offer.kind === 'apk') {
      Linking.openURL(offer.url).catch(() => {});
      setOffer(null);
      return;
    }
    setOffer({ kind: 'ota', busy: true });
    try {
      await Updates.fetchUpdateAsync();
      await Updates.reloadAsync(); // restarts the app on the new version
    } catch {
      setOffer({ kind: 'ota', busy: false, error: 'Couldn’t download the update. Try again.' });
    }
  }, [offer]);

  const dismiss = useCallback(() => {
    if (offer?.kind === 'apk') dismissedRef.current = `apk:${offer.versionCode}`;
    else if (offer) dismissedRef.current = 'ota';
    setOffer(null);
  }, [offer]);

  return { offer, accept, dismiss };
}

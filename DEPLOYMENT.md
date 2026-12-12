# Vibify — deploy guide

Vibify has three parts. All of them use one codebase:

| Part | Where it runs | What it does |
|---|---|---|
| Website + API (`src/`, `api/`) | Vercel (region `bom1`, Mumbai) | The app UI. Also the API: login, library sync, rooms, and the music catalog |
| Database (`db/schema.sql`) | Neon Postgres | Users, liked songs, history, listening time, rooms |
| Android / iOS app (`mobile/`) | Expo (EAS Build) | Shows the deployed website full-screen with native extras |

The music comes straight from JioSaavn's full catalog, through our own `/api/saavn`. Responses are cached on Vercel's CDN. If that ever fails, the app falls back to a public JioSaavn wrapper.

---

## 1. Neon database (one time)

1. Create a project at https://console.neon.tech. Pick the region closest to your users, e.g. **AWS Asia Pacific (Singapore)**.
2. Copy the connection string into `.env.local` as `DATABASE_URL=...`.
3. Create the tables:
   ```bash
   npm run db:migrate
   ```
   You can run this again at any time. It only creates what is missing.

The Neon driver talks over HTTPS, one stateless request per query. There is no connection pool that can run out. Neon's free tier suspends the compute when it is idle. The first query wakes it automatically, which takes about half a second.

## 2. Bring over the Supabase data (one time, optional)

```bash
SUPABASE_URL=https://xxxx.supabase.co \
SUPABASE_SERVICE_ROLE_KEY=eyJ... \
npm run db:import-supabase
```

This copies users (matched by email and Google account), liked songs, play history and listening time. Old users sign in with the same Google account and find their library there. You can run it more than once: rows that already exist are skipped.

## 3. Google sign-in

1. Go to https://console.cloud.google.com → APIs & Services → Credentials → **Create OAuth client ID** → *Web application*.
2. Under **Authorized redirect URIs**, add:
   - `https://YOUR-DOMAIN/api/auth/google/callback`
   - `http://localhost:5173/api/auth/google/callback`
3. Put the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

The mobile app uses the same web client. It opens Google in the phone's browser and comes back through the `vibify://auth` link, so it needs no extra Google setup.

## 4. Vercel

In Vercel → Project → Settings → Environment Variables, add these for **Production** and **Preview**:

```
DATABASE_URL
AUTH_SECRET            (48+ random chars: node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))")
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
JAMENDO_CLIENT_ID
JAMENDO_CLIENT_SECRET
```

You can delete the old `VITE_SUPABASE_*` variables. Then push to `main`, or click **Redeploy**.

Check that it works:
- `https://YOUR-DOMAIN/api/saavn?action=search&q=kesariya` returns songs
- Signing up with email works
- **Continue with Google** works

## 5. Local development

```bash
cp .env.example .env.local   # fill in the values
npm install
npm run dev                  # http://localhost:5173, the /api routes run inside Vite
```

## 6. Android APK and iOS app (Expo)

```bash
cd mobile
npm install
```

1. In `mobile/eas.json`, set `VIBIFY_WEB_URL` to your real website URL.
2. Run the builds:

```bash
npx eas-cli@latest build -p android --profile preview      # → installable .apk
npx eas-cli@latest build -p android --profile production   # → .aab for Play Store
npx eas-cli@latest build -p ios --profile production       # → needs an Apple Developer account
npx eas-cli@latest submit -p ios                           # → upload to App Store / TestFlight
```

The app loads the live website. Website deploys show up in the app right away, with no new build. You only need a new build after changing files in `mobile/`.

To try the app against your laptop:

```bash
VIBIFY_WEB_URL=http://YOUR-LAN-IP:5173 npx expo start
```

Then open it with Expo Go.

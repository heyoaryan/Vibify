/**
 * /api/auth — Vibify accounts on Neon Postgres.
 *
 *   POST {action:'register', email, password, name}  → { token, user }
 *   POST {action:'login', email, password}           → { token, user }
 *   GET  ?action=me                                  → { user, token? }  (token re-issued when old)
 *   POST {action:'update-profile', name}             → { user }
 *   POST {action:'logout-all'}                       → signs out every device
 *   POST {action:'delete-account', confirm:'DELETE'} → deletes the account and all its data
 *   GET  ?action=google&redirect=<url>               → 302 to Google
 *   GET  /api/auth/google/callback (rewritten here)  → 302 to <redirect>#vibify_token=…
 *
 * `redirect` may be this site (web) or the app's deep link vibify:// (Expo app),
 * so the same Google flow works for the website, Android and iOS.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { rows } from './_lib/db.js';
import { HttpError, body, handle, originOf, q } from './_lib/http.js';
import {
  type DbUser, hashPassword, issueToken, publicUser, requireUser,
  signState, verifyPassword, verifyState,
} from './_lib/auth.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normEmail(e: unknown): string {
  return String(e ?? '').trim().toLowerCase();
}

async function findByEmail(email: string): Promise<DbUser | undefined> {
  const [u] = await rows<DbUser>`
    select id, email, name, avatar, password_hash, google_sub, token_version
    from users where email = ${email}`;
  return u;
}

async function respondWithSession(res: VercelResponse, user: DbUser) {
  res.status(200).json({ token: await issueToken(user), user: publicUser(user) });
}

// ─── Google OAuth ─────────────────────────────────────────────────────────────

function googleRedirectUri(req: VercelRequest) {
  return `${originOf(req)}/api/auth/google/callback`;
}

/** Only send tokens back to ourselves or to the native app's own URL scheme. */
function safeRedirect(req: VercelRequest, raw: string): string {
  const origin = originOf(req);
  if (!raw) return `${origin}/`;
  if (/^(vibify|exp|exps):\/\//i.test(raw)) return raw;
  try {
    const url = new URL(raw, origin);
    if (url.origin === origin) return url.toString();
  } catch { /* fall through */ }
  return `${origin}/`;
}

function withFragment(url: string, params: Record<string, string>) {
  const base = url.split('#')[0];
  return `${base}#${new URLSearchParams(params).toString()}`;
}

async function googleStart(req: VercelRequest, res: VercelResponse) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new HttpError(500, 'GOOGLE_CLIENT_ID is not configured');
  const redirect = safeRedirect(req, q(req, 'redirect'));
  const state = await signState({ redirect });
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: googleRedirectUri(req),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  res.redirect(302, `https://accounts.google.com/o/oauth2/v2/auth?${params}`);
}

type GoogleProfile = { sub: string; email?: string; email_verified?: boolean; name?: string; picture?: string };

async function googleCallback(req: VercelRequest, res: VercelResponse) {
  let redirect = `${originOf(req)}/`;
  try {
    const st = await verifyState<{ redirect: string }>(q(req, 'state'));
    redirect = safeRedirect(req, st.redirect);
  } catch {
    res.redirect(302, withFragment(redirect, { vibify_auth_error: 'Login expired, please try again' }));
    return;
  }

  try {
    if (q(req, 'error')) throw new Error('Google sign-in was cancelled');
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: q(req, 'code'),
        client_id: process.env.GOOGLE_CLIENT_ID ?? '',
        client_secret: process.env.GOOGLE_CLIENT_SECRET ?? '',
        redirect_uri: googleRedirectUri(req),
        grant_type: 'authorization_code',
      }),
    });
    const tokens = (await tokenRes.json()) as { access_token?: string; error_description?: string };
    if (!tokens.access_token) throw new Error(tokens.error_description || 'Google sign-in failed');

    const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    const g = (await infoRes.json()) as GoogleProfile;
    if (!g.sub || !g.email || g.email_verified === false) throw new Error('Google account has no verified email');

    const email = normEmail(g.email);
    let [user] = await rows<DbUser>`
      select id, email, name, avatar, password_hash, google_sub, token_version
      from users where google_sub = ${g.sub}`;
    if (!user) {
      // Link to an existing email account (e.g. migrated from Supabase) or create one
      [user] = await rows<DbUser>`
        insert into users (email, name, avatar, google_sub)
        values (${email}, ${g.name || email.split('@')[0]}, ${g.picture ?? null}, ${g.sub})
        on conflict (email) do update set
          google_sub = excluded.google_sub,
          avatar     = coalesce(users.avatar, excluded.avatar),
          updated_at = now()
        returning id, email, name, avatar, password_hash, google_sub, token_version`;
    } else if (g.picture && g.picture !== user.avatar) {
      [user] = await rows<DbUser>`
        update users set avatar = ${g.picture}, updated_at = now() where id = ${user.id}
        returning id, email, name, avatar, password_hash, google_sub, token_version`;
    }

    res.redirect(302, withFragment(redirect, { vibify_token: await issueToken(user) }));
  } catch (err) {
    console.error('[auth] google callback:', err);
    const msg = err instanceof Error ? err.message : 'Google sign-in failed';
    res.redirect(302, withFragment(redirect, { vibify_auth_error: msg }));
  }
}

// ─── Handler ──────────────────────────────────────────────────────────────────

export default handle(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const b = body<Record<string, unknown>>(req);
  const action = q(req, 'action') || String(b.action ?? '');

  switch (action) {
    case 'register': {
      const email = normEmail(b.email);
      const password = String(b.password ?? '');
      const name = String(b.name ?? '').trim().slice(0, 60) || email.split('@')[0];
      if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address');
      if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters');

      const existing = await findByEmail(email);
      if (existing) {
        // Never let a sign-up attach a password to someone else's (e.g. Google) account
        throw new HttpError(409, existing.password_hash
          ? 'An account with this email already exists. Sign in instead.'
          : 'This email is registered with Google. Use "Continue with Google".');
      }
      const hash = await hashPassword(password);
      const [user] = await rows<DbUser>`
        insert into users (email, name, password_hash) values (${email}, ${name}, ${hash})
        on conflict (email) do nothing
        returning id, email, name, avatar, password_hash, google_sub, token_version`;
      if (!user) throw new HttpError(409, 'An account with this email already exists. Sign in instead.');
      return respondWithSession(res, user);
    }

    case 'login': {
      const email = normEmail(b.email);
      const user = await findByEmail(email);
      const ok = await verifyPassword(String(b.password ?? ''), user?.password_hash ?? null);
      if (!user || !ok) {
        if (user && !user.password_hash) {
          throw new HttpError(401, 'This account uses Google sign-in. Use "Continue with Google".');
        }
        throw new HttpError(401, 'Wrong email or password');
      }
      return respondWithSession(res, user);
    }

    case 'me': {
      const user = await requireUser(req);
      // Sliding session: hand out a fresh token once the current one is a week old
      const weekOld = Date.now() / 1000 - user.iat > 7 * 24 * 3600;
      res.status(200).json({
        user: publicUser(user),
        ...(weekOld ? { token: await issueToken(user) } : {}),
      });
      return;
    }

    case 'update-profile': {
      const user = await requireUser(req);
      const name = String(b.name ?? '').trim().slice(0, 60);
      if (!name) throw new HttpError(400, 'Name cannot be empty');
      const [u] = await rows<DbUser>`
        update users set name = ${name}, updated_at = now() where id = ${user.id}
        returning id, email, name, avatar, password_hash, google_sub, token_version`;
      res.status(200).json({ user: publicUser(u) });
      return;
    }

    case 'logout-all': {
      const user = await requireUser(req);
      await rows`update users set token_version = token_version + 1 where id = ${user.id}`;
      res.status(200).json({ ok: true });
      return;
    }

    case 'delete-account': {
      const user = await requireUser(req);
      if (b.confirm !== 'DELETE') throw new HttpError(400, 'Confirmation required');
      // liked songs, history, listening time and playlists go with it (on delete cascade);
      // leave any rooms the user is in
      await rows`
        update rooms set members = coalesce((select jsonb_agg(m) from jsonb_array_elements(members) m where m->>'id' <> ${user.id}), '[]'::jsonb),
                         version = version + 1
        where members @> ${JSON.stringify([{ id: user.id }])}::jsonb`;
      await rows`delete from rooms where jsonb_array_length(members) = 0`;
      await rows`delete from users where id = ${user.id}`;
      res.status(200).json({ ok: true });
      return;
    }

    case 'google':
      return googleStart(req, res);

    case 'google-callback':
      return googleCallback(req, res);

    default:
      throw new HttpError(400, 'Unknown action');
  }
});

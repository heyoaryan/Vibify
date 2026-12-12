import type { VercelRequest } from '@vercel/node';
import { SignJWT, jwtVerify } from 'jose';
import { randomBytes, scrypt as _scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { rows } from './db.js';
import { HttpError } from './http.js';

const scrypt = promisify(_scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const TOKEN_TTL_DAYS = 60;

export type DbUser = {
  id: string;
  email: string;
  name: string;
  avatar: string | null;
  password_hash: string | null;
  google_sub: string | null;
  token_version: number;
};

export type PublicUser = { id: string; email: string; name: string; avatar: string | null };

export function publicUser(u: DbUser): PublicUser {
  return { id: u.id, email: u.email, name: u.name, avatar: u.avatar };
}

function secret(): Uint8Array {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new HttpError(500, 'AUTH_SECRET is not configured (min 32 chars)');
  return new TextEncoder().encode(s);
}

// ─── Passwords (scrypt, built into Node — no native deps) ────────────────────

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored?.startsWith('scrypt$')) return false;
  const [, saltB64, keyB64] = stored.split('$');
  const expected = Buffer.from(keyB64, 'base64');
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// ─── Session tokens (JWT, HS256) ─────────────────────────────────────────────

export async function issueToken(u: Pick<DbUser, 'id' | 'token_version'>): Promise<string> {
  return new SignJWT({ ver: u.token_version })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(u.id)
    .setIssuedAt()
    .setExpirationTime(`${TOKEN_TTL_DAYS}d`)
    .sign(secret());
}

/** Short-lived signed blob used for the OAuth `state` parameter. */
export async function signState(data: Record<string, unknown>): Promise<string> {
  return new SignJWT(data).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('15m').sign(secret());
}

export async function verifyState<T>(token: string): Promise<T> {
  const { payload } = await jwtVerify(token, secret());
  return payload as T;
}

/** Resolve the signed-in user from `Authorization: Bearer <token>`, or null. */
export async function optionalUser(req: VercelRequest): Promise<(DbUser & { iat: number }) | null> {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return null;
  let sub: string, ver: number, iat: number;
  try {
    const { payload } = await jwtVerify(token, secret());
    sub = String(payload.sub);
    ver = Number(payload.ver ?? 0);
    iat = Number(payload.iat ?? 0);
  } catch {
    return null;
  }
  const [user] = await rows<DbUser>`
    select id, email, name, avatar, password_hash, google_sub, token_version
    from users where id = ${sub}`;
  if (!user || user.token_version !== ver) return null;
  return { ...user, iat };
}

export async function requireUser(req: VercelRequest): Promise<DbUser & { iat: number }> {
  const user = await optionalUser(req);
  if (!user) throw new HttpError(401, 'Not signed in');
  return user;
}

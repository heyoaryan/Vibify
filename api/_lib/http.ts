import type { VercelRequest, VercelResponse } from '@vercel/node';

/** Shared CORS + preflight handling. Returns true when the request was a preflight. */
export function cors(req: VercelRequest, res: VercelResponse, methods = 'GET, POST, OPTIONS'): boolean {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', methods);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Authorization');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return true;
  }
  return false;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Parsed JSON body (Vercel parses JSON already; the dev server may hand us a string). */
export function body<T = Record<string, unknown>>(req: VercelRequest): T {
  const b = req.body as unknown;
  if (!b) return {} as T;
  if (typeof b === 'string') {
    try { return JSON.parse(b) as T; } catch { return {} as T; }
  }
  return b as T;
}

export function q(req: VercelRequest, key: string): string {
  const v = req.query[key];
  return (Array.isArray(v) ? v[0] : v) ?? '';
}

/** Wrap a handler so thrown HttpErrors become JSON responses. */
export function handle(
  fn: (req: VercelRequest, res: VercelResponse) => Promise<void>,
  methods?: string,
) {
  return async (req: VercelRequest, res: VercelResponse) => {
    if (cors(req, res, methods)) return;
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('[api] unhandled error:', err);
      res.status(500).json({ error: 'Server error' });
    }
  };
}

/** Public origin of this deployment, e.g. https://vibify.vercel.app */
export function originOf(req: VercelRequest): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, '');
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0] || 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'localhost:5173';
  const scheme = host.startsWith('localhost') || host.startsWith('127.') ? 'http' : proto;
  return `${scheme}://${host}`;
}

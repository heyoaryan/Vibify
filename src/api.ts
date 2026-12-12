/**
 * Tiny client for Vibify's own backend (/api/*, Neon Postgres behind it).
 * Holds the session token and attaches it to every request.
 */

const TOKEN_KEY = 'vibify-auth-token';

export function getToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* storage unavailable */ }
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type Opts = { method?: 'GET' | 'POST'; body?: unknown; query?: Record<string, string | number>; signal?: AbortSignal; keepalive?: boolean };

export async function api<T = unknown>(endpoint: 'auth' | 'data' | 'rooms', opts: Opts = {}): Promise<T> {
  const qs = opts.query ? `?${new URLSearchParams(Object.entries(opts.query).map(([k, v]) => [k, String(v)]))}` : '';
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`/api/${endpoint}${qs}`, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'),
      headers: {
        Accept: 'application/json',
        ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
      keepalive: opts.keepalive,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'No internet connection');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error || `Request failed (${res.status})`);
  return data as T;
}

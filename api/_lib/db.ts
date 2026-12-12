import { neon } from '@neondatabase/serverless';
import { HttpError } from './http.js';

type Sql = ReturnType<typeof neon>;
let _sql: Sql | null = null;

/**
 * Neon serverless SQL client (HTTP driver).
 * Every query is a single stateless HTTPS request, so there is no connection
 * pool to exhaust and nothing to keep alive between serverless invocations.
 * Neon wakes a suspended compute automatically on the first query.
 */
export function db(): Sql {
  if (_sql) return _sql;
  const url = process.env.DATABASE_URL;
  if (!url) throw new HttpError(500, 'DATABASE_URL is not configured');
  _sql = neon(url);
  return _sql;
}

export type Row = Record<string, unknown>;

/** Run a tagged-template query and return rows as plain objects. */
export async function rows<T = Row>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T[]> {
  const sql = db();
  const result = await sql(strings, ...values);
  return result as unknown as T[];
}

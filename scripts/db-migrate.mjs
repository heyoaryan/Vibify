/**
 * Applies db/schema.sql to the Neon database in DATABASE_URL.
 *   npm run db:migrate
 * Reads .env.local / .env automatically. Safe to re-run (everything is "if not exists").
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { config } from 'dotenv';
import { neon } from '@neondatabase/serverless';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
config({ path: join(root, '.env.local') });
config({ path: join(root, '.env') });

if (!process.env.DATABASE_URL) {
  console.error('✗ DATABASE_URL is not set. Add your Neon connection string to .env.local');
  process.exit(1);
}

const sql = neon(process.env.DATABASE_URL);
const statements = readFileSync(join(root, 'db/schema.sql'), 'utf8')
  .replace(/--.*$/gm, '')
  .split(/;\s*$/m)
  .map(s => s.trim())
  .filter(Boolean);

for (const stmt of statements) {
  await sql.query(stmt);
  console.log('✓', stmt.split('\n')[0].slice(0, 80));
}
console.log(`\nDone — ${statements.length} statements applied.`);

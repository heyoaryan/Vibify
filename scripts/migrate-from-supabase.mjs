/**
 * One-time copy of Vibify data from Supabase → Neon.
 *
 *   SUPABASE_URL=https://xxxx.supabase.co \
 *   SUPABASE_SERVICE_ROLE_KEY=eyJ... \
 *   npm run db:import-supabase
 *
 * - Users are matched by email (and their Google account id), so when someone
 *   signs in with the same Google account / email on Neon they get their data back.
 * - Copies liked_songs, play_history and listen_stats.
 * - Safe to re-run: existing rows are skipped.
 * The service-role key is only read from the environment; never commit it.
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { neon } from '@neondatabase/serverless';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
config({ path: join(root, '.env.local') });
config({ path: join(root, '.env') });

const SB_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
if (!process.env.DATABASE_URL) { console.error('✗ DATABASE_URL (Neon) is not set'); process.exit(1); }
if (!SB_URL || !SB_KEY) { console.error('✗ Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY'); process.exit(1); }

const sql = neon(process.env.DATABASE_URL);
const headers = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` };

async function sbUsers() {
  const all = [];
  for (let page = 1; ; page++) {
    const r = await fetch(`${SB_URL}/auth/v1/admin/users?page=${page}&per_page=1000`, { headers });
    if (!r.ok) throw new Error(`Supabase users: ${r.status} ${await r.text()}`);
    const { users = [] } = await r.json();
    all.push(...users);
    if (users.length < 1000) return all;
  }
}

async function sbTable(table) {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const r = await fetch(`${SB_URL}/rest/v1/${table}?select=*&limit=1000&offset=${offset}`, { headers });
    if (r.status === 404) { console.log(`  (table ${table} not found — skipped)`); return out; }
    if (!r.ok) throw new Error(`Supabase ${table}: ${r.status} ${await r.text()}`);
    const page = await r.json();
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

// ── Users ────────────────────────────────────────────────────────────────────
console.log('→ Users');
const idMap = new Map(); // supabase uuid → neon uuid
let skipped = 0;
for (const u of await sbUsers()) {
  const email = (u.email || '').trim().toLowerCase();
  if (!email) { skipped++; continue; }
  const meta = u.user_metadata || {};
  const google = (u.identities || []).find(i => i.provider === 'google');
  const googleSub = google?.identity_data?.sub || google?.id || null;
  const name = meta.full_name || meta.name || email.split('@')[0];
  const avatar = meta.avatar_url || meta.picture || null;
  const [row] = await sql`
    insert into users (email, name, avatar, google_sub, created_at)
    values (${email}, ${name}, ${avatar}, ${googleSub}, ${u.created_at || new Date().toISOString()})
    on conflict (email) do update set google_sub = coalesce(users.google_sub, excluded.google_sub)
    returning id`;
  idMap.set(u.id, row.id);
}
console.log(`  ${idMap.size} users copied${skipped ? `, ${skipped} without email skipped` : ''}`);

// ── Liked songs ──────────────────────────────────────────────────────────────
console.log('→ liked_songs');
let n = 0;
for (const r of await sbTable('liked_songs')) {
  const uid = idMap.get(r.user_id);
  if (!uid) continue;
  await sql`
    insert into liked_songs (user_id, song_id, title, artist, album, year, duration, hue, hue2, src, genre, image_url, liked_at)
    values (${uid}, ${r.song_id}, ${r.title ?? ''}, ${r.artist ?? ''}, ${r.album ?? ''}, ${r.year ?? 0}, ${r.duration ?? 0},
            ${r.hue ?? 200}, ${r.hue2 ?? 220}, ${r.src ?? ''}, ${r.genre ?? ''}, ${r.image_url ?? null}, ${r.liked_at ?? new Date().toISOString()})
    on conflict (user_id, song_id) do nothing`;
  n++;
}
console.log(`  ${n} liked songs`);

// ── Play history ─────────────────────────────────────────────────────────────
console.log('→ play_history');
n = 0;
for (const table of ['play_history', 'recent_played']) {
  for (const r of await sbTable(table)) {
    const uid = idMap.get(r.user_id);
    if (!uid) continue;
    await sql`
      insert into play_history (user_id, song_id, title, artist, image_url, hue, played_at)
      select ${uid}, ${r.song_id}, ${r.title ?? ''}, ${r.artist ?? ''}, ${r.image_url ?? null}, ${r.hue ?? 200}, ${r.played_at}
      where not exists (select 1 from play_history where user_id = ${uid} and song_id = ${r.song_id} and played_at = ${r.played_at})`;
    n++;
  }
}
console.log(`  ${n} plays`);

// ── Listening time ───────────────────────────────────────────────────────────
console.log('→ listen_stats');
n = 0;
for (const r of await sbTable('listen_stats')) {
  const uid = idMap.get(r.user_id);
  if (!uid) continue;
  await sql`
    insert into listen_stats (user_id, total_seconds) values (${uid}, ${r.total_seconds ?? 0})
    on conflict (user_id) do update set total_seconds = greatest(listen_stats.total_seconds, excluded.total_seconds)`;
  n++;
}
console.log(`  ${n} users' listening time`);
console.log('\n✓ Migration finished.');

-- ════════════════════════════════════════════════════════════════════════════
-- Vibify — Neon Postgres schema
-- Run with:  npm run db:migrate   (safe to run again any time)
-- Each statement ends with a semicolon on its own line end; no $$ bodies,
-- so the migrate script can send them one by one over Neon's HTTP driver.
-- ════════════════════════════════════════════════════════════════════════════

create table if not exists users (
  id             uuid primary key default gen_random_uuid(),
  email          text not null unique,
  name           text not null default '',
  avatar         text,
  password_hash  text,
  google_sub     text unique,
  token_version  integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table if not exists liked_songs (
  user_id    uuid not null references users (id) on delete cascade,
  song_id    text not null,
  title      text not null default '',
  artist     text not null default '',
  album      text not null default '',
  year       integer not null default 0,
  duration   integer not null default 0,
  hue        integer not null default 200,
  hue2       integer not null default 220,
  src        text not null default '',
  genre      text not null default '',
  image_url  text,
  provider   text,
  liked_at   timestamptz not null default now(),
  primary key (user_id, song_id)
);

create index if not exists liked_songs_user_liked_at_idx on liked_songs (user_id, liked_at desc);

create table if not exists play_history (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references users (id) on delete cascade,
  song_id    text not null,
  title      text not null default '',
  artist     text not null default '',
  image_url  text,
  hue        integer not null default 200,
  played_at  timestamptz not null default now()
);

create index if not exists play_history_user_played_at_idx on play_history (user_id, played_at desc);

create table if not exists listen_stats (
  user_id        uuid primary key references users (id) on delete cascade,
  total_seconds  bigint not null default 0,
  updated_at     timestamptz not null default now()
);

create table if not exists rooms (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique,
  host_id          text not null,
  members          jsonb not null default '[]'::jsonb,
  status           text not null default 'waiting',
  is_playing       boolean not null default false,
  position         double precision not null default 0,
  max_members      integer not null default 6,
  queue            jsonb not null default '[]'::jsonb,
  current_index    integer not null default 0,
  current_song     jsonb,
  current_song_id  text,
  last_changed_by  text,
  version          integer not null default 1,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists rooms_updated_at_idx on rooms (updated_at);
create index if not exists rooms_members_gin_idx on rooms using gin (members jsonb_path_ops);

-- User playlists. Songs are stored as JSON snapshots (title, artist, art, src…)
-- so a playlist renders without extra catalog lookups.
create table if not exists playlists (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users (id) on delete cascade,
  name         text not null,
  description  text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists playlists_user_idx on playlists (user_id, updated_at desc);

create table if not exists playlist_songs (
  playlist_id  uuid not null references playlists (id) on delete cascade,
  song_id      text not null,
  song         jsonb not null,
  added_at     timestamptz not null default now(),
  primary key (playlist_id, song_id)
);

create index if not exists playlist_songs_order_idx on playlist_songs (playlist_id, added_at);

-- When the stored playback position was reported (server epoch seconds), so
-- listeners can extrapolate where the song is now.
alter table rooms add column if not exists position_at double precision not null default 0;

/**
 * /api/data — per-user library sync (liked songs, play history, listen time).
 *
 *   GET  ?action=likes                       → { likes: Row[] }
 *   POST {action:'like', song}               → { ok }
 *   POST {action:'unlike', songId}           → { ok }
 *   GET  ?action=history                     → { history: Row[] }
 *   POST {action:'play', play}               → { ok }
 *   GET  ?action=stats                       → { totalSeconds }
 *   POST {action:'listen', totalSeconds}     → { totalSeconds }
 *
 *   GET  ?action=playlists                   → { playlists: [{ id, name, count, covers[] }] }
 *   GET  ?action=playlist&id=…               → { playlist, songs }
 *   POST {action:'playlist-create', name, song?}   → { playlist }
 *   POST {action:'playlist-rename', id, name}      → { ok }
 *   POST {action:'playlist-delete', id}            → { ok }
 *   POST {action:'playlist-add', id, song}         → { ok, added }
 *   POST {action:'playlist-remove', id, songId}    → { ok }
 */
import { rows } from './_lib/db.js';
import { HttpError, body, handle, q } from './_lib/http.js';
import { requireUser } from './_lib/auth.js';

const MAX_HISTORY = 50;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Playlist id from the request, or a 404 when it is not a valid uuid. */
function pid(v: unknown): string {
  const id = String(v ?? '');
  if (!UUID_RE.test(id)) throw new HttpError(404, 'Playlist not found');
  return id;
}

const str = (v: unknown, max = 500) => String(v ?? '').slice(0, max);
const int = (v: unknown, d = 0) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : d);

export default handle(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = await requireUser(req);
  const b = body<Record<string, unknown>>(req);
  const action = q(req, 'action') || String(b.action ?? '');

  switch (action) {
    case 'likes': {
      const likes = await rows`
        select song_id, title, artist, album, year, duration, hue, hue2, src, genre, image_url, provider, liked_at
        from liked_songs where user_id = ${user.id}
        order by liked_at desc limit 5000`;
      res.status(200).json({ likes });
      return;
    }

    case 'like': {
      const s = (b.song ?? {}) as Record<string, unknown>;
      if (!s.id) throw new HttpError(400, 'song.id required');
      await rows`
        insert into liked_songs
          (user_id, song_id, title, artist, album, year, duration, hue, hue2, src, genre, image_url, provider, liked_at)
        values (${user.id}, ${str(s.id, 100)}, ${str(s.title)}, ${str(s.artist)}, ${str(s.album)},
                ${int(s.year)}, ${int(s.duration)}, ${int(s.hue, 200)}, ${int(s.hue2, 220)},
                ${str(s.src, 2000)}, ${str(s.genre, 100)}, ${s.imageUrl ? str(s.imageUrl, 2000) : null},
                ${s.provider ? str(s.provider, 20) : null}, now())
        on conflict (user_id, song_id) do update set liked_at = now()`;
      res.status(200).json({ ok: true });
      return;
    }

    case 'unlike': {
      await rows`delete from liked_songs where user_id = ${user.id} and song_id = ${str(b.songId, 100)}`;
      res.status(200).json({ ok: true });
      return;
    }

    case 'history': {
      const history = await rows`
        select distinct on (song_id) song_id, title, artist, image_url, hue, played_at
        from play_history where user_id = ${user.id}
        order by song_id, played_at desc`;
      history.sort((a, b2) => +new Date(String(b2.played_at)) - +new Date(String(a.played_at)));
      res.status(200).json({ history: history.slice(0, MAX_HISTORY) });
      return;
    }

    case 'play': {
      const p = (b.play ?? {}) as Record<string, unknown>;
      if (!p.songId) throw new HttpError(400, 'play.songId required');
      const playedAt = new Date(int(p.playedAt, Date.now()));
      await rows`
        insert into play_history (user_id, song_id, title, artist, image_url, hue, played_at)
        values (${user.id}, ${str(p.songId, 100)}, ${str(p.title)}, ${str(p.artist)},
                ${p.imageUrl ? str(p.imageUrl, 2000) : null}, ${int(p.hue, 200)}, ${playedAt.toISOString()})`;
      // Keep the table small: only the newest 500 plays per user
      if (Math.random() < 0.1) {
        await rows`
          delete from play_history where user_id = ${user.id} and id not in (
            select id from play_history where user_id = ${user.id} order by played_at desc limit 500)`;
      }
      res.status(200).json({ ok: true });
      return;
    }

    case 'stats': {
      const [r] = await rows<{ total_seconds: string }>`
        select total_seconds from listen_stats where user_id = ${user.id}`;
      res.status(200).json({ totalSeconds: Number(r?.total_seconds ?? 0) });
      return;
    }

    case 'listen': {
      // Devices report their running total; the server keeps the highest value seen
      const total = Math.max(0, int(b.totalSeconds));
      const [r] = await rows<{ total_seconds: string }>`
        insert into listen_stats (user_id, total_seconds, updated_at) values (${user.id}, ${total}, now())
        on conflict (user_id) do update set
          total_seconds = greatest(listen_stats.total_seconds, excluded.total_seconds),
          updated_at = now()
        returning total_seconds`;
      res.status(200).json({ totalSeconds: Number(r.total_seconds) });
      return;
    }

    case 'playlists': {
      const playlists = await rows`
        select p.id, p.name, p.description, p.updated_at,
               (select count(*)::int from playlist_songs ps where ps.playlist_id = p.id) as count,
               coalesce((select json_agg(x.img) from (
                 select ps.song->>'imageUrl' as img from playlist_songs ps
                 where ps.playlist_id = p.id and ps.song->>'imageUrl' is not null
                 order by ps.added_at limit 4) x), '[]'::json) as covers
        from playlists p where p.user_id = ${user.id}
        order by p.updated_at desc limit 200`;
      res.status(200).json({ playlists });
      return;
    }

    case 'playlist': {
      const id = pid(q(req, 'id'));
      const [playlist] = await rows`select id, name, description, created_at, updated_at from playlists where id = ${id} and user_id = ${user.id}`;
      if (!playlist) throw new HttpError(404, 'Playlist not found');
      const songs = await rows<{ song: unknown }>`select song from playlist_songs where playlist_id = ${id} order by added_at`;
      res.status(200).json({ playlist, songs: songs.map(r => r.song) });
      return;
    }

    case 'playlist-create': {
      const name = str(b.name, 80).trim() || 'My playlist';
      const [count] = await rows<{ n: number }>`select count(*)::int as n from playlists where user_id = ${user.id}`;
      if (count.n >= 200) throw new HttpError(400, 'You can have up to 200 playlists');
      const [playlist] = await rows`insert into playlists (user_id, name) values (${user.id}, ${name}) returning id, name, description, created_at, updated_at`;
      const song = b.song as Record<string, unknown> | undefined;
      if (song?.id) {
        await rows`insert into playlist_songs (playlist_id, song_id, song) values (${playlist.id}, ${str(song.id, 100)}, ${JSON.stringify(song)}::jsonb) on conflict do nothing`;
      }
      res.status(200).json({ playlist });
      return;
    }

    case 'playlist-rename': {
      const name = str(b.name, 80).trim();
      if (!name) throw new HttpError(400, 'Name cannot be empty');
      await rows`update playlists set name = ${name}, updated_at = now() where id = ${pid(b.id)} and user_id = ${user.id}`;
      res.status(200).json({ ok: true });
      return;
    }

    case 'playlist-delete': {
      await rows`delete from playlists where id = ${pid(b.id)} and user_id = ${user.id}`;
      res.status(200).json({ ok: true });
      return;
    }

    case 'playlist-add': {
      const song = (b.song ?? {}) as Record<string, unknown>;
      if (!song.id) throw new HttpError(400, 'song.id required');
      const id = pid(b.id);
      const [owned] = await rows`select id from playlists where id = ${id} and user_id = ${user.id}`;
      if (!owned) throw new HttpError(404, 'Playlist not found');
      const [n] = await rows<{ n: number }>`select count(*)::int as n from playlist_songs where playlist_id = ${id}`;
      if (n.n >= 2000) throw new HttpError(400, 'Playlist is full (2000 songs)');
      const added = await rows`
        insert into playlist_songs (playlist_id, song_id, song) values (${id}, ${str(song.id, 100)}, ${JSON.stringify(song)}::jsonb)
        on conflict do nothing returning song_id`;
      await rows`update playlists set updated_at = now() where id = ${id}`;
      res.status(200).json({ ok: true, added: added.length > 0 });
      return;
    }

    case 'playlist-remove': {
      const id = pid(b.id);
      await rows`
        delete from playlist_songs ps using playlists p
        where ps.playlist_id = p.id and p.id = ${id} and p.user_id = ${user.id} and ps.song_id = ${str(b.songId, 100)}`;
      await rows`update playlists set updated_at = now() where id = ${id} and user_id = ${user.id}`;
      res.status(200).json({ ok: true });
      return;
    }

    default:
      throw new HttpError(400, 'Unknown action');
  }
});

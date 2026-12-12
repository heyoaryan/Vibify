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
 */
import { rows } from './_lib/db.js';
import { HttpError, body, handle, q } from './_lib/http.js';
import { requireUser } from './_lib/auth.js';

const MAX_HISTORY = 50;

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

    default:
      throw new HttpError(400, 'Unknown action');
  }
});

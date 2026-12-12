/**
 * /api/rooms — listening rooms on Neon (replaces Supabase Realtime).
 *
 * Every write bumps `version`. Clients poll `get` with `since=<version>` and
 * receive `{ unchanged: true }` (tiny response) until something changes.
 *
 *   POST {action:'create', maxMembers, queue}         → { room }
 *   POST {action:'join', code}                        → { room }
 *   GET  ?action=get&id=…&since=<version>             → { room } | { unchanged: true }
 *   POST {action:'update', id, patch}                 → { room }
 *   POST {action:'leave', id}                         → { ok }
 *   POST {action:'heartbeat', id}                     → { room }  (marks you present,
 *                                                         drops members silent for 75s)
 *
 * Every room row also carries server_now (epoch seconds) so clients can work
 * out the live position: position + (server_now - position_at) while playing.
 *
 * Rows are returned in the same snake_case shape the client already understands.
 */
import { rows } from './_lib/db.js';
import { HttpError, body, handle, q } from './_lib/http.js';
import { requireUser } from './_lib/auth.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_ALLOWED_MEMBERS = 12;

function code(): string {
  let c = '';
  for (let i = 0; i < 6; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return c;
}

type Room = Record<string, unknown> & { id: string; version: number; host_id: string; members: Array<{ id: string }> };

const memberFilter = (userId: string) => JSON.stringify([{ id: userId }]);

export default handle(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = await requireUser(req);
  const b = body<Record<string, unknown>>(req);
  const action = q(req, 'action') || String(b.action ?? '');
  const me = { id: user.id, name: user.name, avatar: user.avatar ?? undefined, seen: Date.now() / 1000 };

  switch (action) {
    case 'create': {
      // Opportunistic cleanup instead of a cron job: drop rooms idle for 6h+
      await rows`delete from rooms where updated_at < now() - interval '6 hours'`;
      const maxMembers = Math.min(MAX_ALLOWED_MEMBERS, Math.max(2, Number(b.maxMembers) || 6));
      const queue = Array.isArray(b.queue) ? b.queue.slice(0, 200) : [];
      for (let attempt = 0; attempt < 6; attempt++) {
        const [room] = await rows<Room>`
          insert into rooms (code, host_id, members, status, is_playing, position, max_members, queue,
                             current_index, last_changed_by)
          values (${code()}, ${user.id}, ${JSON.stringify([me])}::jsonb, 'waiting', false, 0, ${maxMembers},
                  ${JSON.stringify(queue)}::jsonb, 0, ${user.id})
          on conflict (code) do nothing
          returning *, extract(epoch from now())::float8 as server_now`;
        if (room) { res.status(200).json({ room }); return; }
      }
      throw new HttpError(500, 'Could not create a room, please retry');
    }

    case 'join': {
      const roomCode = String(b.code ?? '').trim().toUpperCase();
      const [existing] = await rows<Room>`select *, extract(epoch from now())::float8 as server_now from rooms where code = ${roomCode}`;
      if (!existing) throw new HttpError(404, 'Room not found');
      if (existing.members.some(m => m.id === user.id)) {
        res.status(200).json({ room: existing });
        return;
      }
      // Atomic: only adds the member if there is still space
      const [room] = await rows<Room>`
        update rooms set members = members || ${JSON.stringify([me])}::jsonb,
                         version = version + 1, updated_at = now()
        where id = ${existing.id}
          and jsonb_array_length(members) < max_members
          and not members @> ${memberFilter(user.id)}::jsonb
        returning *, extract(epoch from now())::float8 as server_now`;
      if (!room) throw new HttpError(409, 'Room is full');
      res.status(200).json({ room });
      return;
    }

    case 'get': {
      const id = q(req, 'id');
      const since = Number(q(req, 'since') || -1);
      const [room] = await rows<Room>`
        select *, extract(epoch from now())::float8 as server_now from rooms where id = ${id} and members @> ${memberFilter(user.id)}::jsonb`;
      if (!room) throw new HttpError(404, 'Room not found');
      if (room.version === since) { res.status(200).json({ unchanged: true, version: since }); return; }
      res.status(200).json({ room });
      return;
    }

    case 'update': {
      const id = String(b.id ?? '');
      const p = (b.patch ?? {}) as Record<string, unknown>;
      const has = (k: string) => Object.prototype.hasOwnProperty.call(p, k);
      const status = p.status === 'playing' || p.status === 'waiting' ? p.status : null;
      const isPlaying = typeof p.is_playing === 'boolean' ? p.is_playing : null;
      const position = Number.isFinite(Number(p.position)) && has('position') ? Number(p.position) : null;
      const hasSong = has('current_song');
      const song = hasSong ? JSON.stringify(p.current_song ?? null) : null;
      const songId = hasSong ? ((p.current_song as { id?: string } | null)?.id ?? null) : null;
      const queue = Array.isArray(p.queue) ? JSON.stringify(p.queue.slice(0, 200)) : null;
      const index = Number.isInteger(p.current_index) ? Number(p.current_index) : null;
      const touch = has('last_changed_by');

      const [room] = await rows<Room>`
        update rooms set
          status          = coalesce(${status}::text, status),
          is_playing      = coalesce(${isPlaying}::boolean, is_playing),
          position        = coalesce(${position}::float8, position),
          position_at     = case when ${position}::float8 is not null then extract(epoch from now()) else position_at end,
          current_song    = case when ${hasSong}::boolean then ${song}::jsonb else current_song end,
          current_song_id = case when ${hasSong}::boolean then ${songId}::text else current_song_id end,
          queue           = coalesce(${queue}::jsonb, queue),
          current_index   = coalesce(${index}::int, current_index),
          last_changed_by = case when ${touch}::boolean then ${user.id} else last_changed_by end,
          version         = version + 1,
          updated_at      = now()
        where id = ${id} and members @> ${memberFilter(user.id)}::jsonb
        returning *, extract(epoch from now())::float8 as server_now`;
      if (!room) throw new HttpError(404, 'Room not found');
      res.status(200).json({ room });
      return;
    }

    case 'heartbeat': {
      const id = String(b.id ?? '');
      const [room] = await rows<Room>`
        update rooms set
          members = (
            select coalesce(jsonb_agg(
              case when m->>'id' = ${user.id}
                   then m || jsonb_build_object('seen', extract(epoch from now()))
                   else m end), '[]'::jsonb)
            from jsonb_array_elements(members) m
            where m->>'id' = ${user.id}
               or coalesce((m->>'seen')::float8, extract(epoch from now())) > extract(epoch from now()) - 75
          ),
          version = version + 1,
          updated_at = now()
        where id = ${id} and members @> ${memberFilter(user.id)}::jsonb
        returning *, extract(epoch from now())::float8 as server_now`;
      if (!room) throw new HttpError(404, 'Room not found');
      // Host went silent → hand the room to the next member
      if (!room.members.some(m => m.id === room.host_id)) {
        const [fixed] = await rows<Room>`
          update rooms set host_id = members->0->>'id', version = version + 1
          where id = ${id} and jsonb_array_length(members) > 0
          returning *, extract(epoch from now())::float8 as server_now`;
        res.status(200).json({ room: fixed ?? room });
        return;
      }
      res.status(200).json({ room });
      return;
    }

    case 'leave': {
      const id = String(b.id ?? '');
      await rows`
        with r as (
          select id,
                 coalesce((select jsonb_agg(m) from jsonb_array_elements(members) m
                           where m->>'id' <> ${user.id}), '[]'::jsonb) as rest
          from rooms where id = ${id}
        )
        update rooms set
          members    = r.rest,
          host_id    = case when rooms.host_id = ${user.id}
                            then coalesce(r.rest->0->>'id', rooms.host_id) else rooms.host_id end,
          version    = version + 1,
          updated_at = now()
        from r where rooms.id = r.id`;
      await rows`delete from rooms where id = ${id} and jsonb_array_length(members) = 0`;
      res.status(200).json({ ok: true });
      return;
    }

    default:
      throw new HttpError(400, 'Unknown action');
  }
});

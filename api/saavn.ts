/**
 * /api/saavn — Vibify's own music catalog server (JioSaavn, full A–Z catalog).
 *
 * Talks to JioSaavn's official web API directly and decrypts stream URLs here,
 * so the app no longer depends on a stranger's public wrapper staying online.
 * If JioSaavn itself fails, search/song fall back to public wrappers.
 * Responses are cached on Vercel's CDN (s-maxage + stale-while-revalidate).
 *
 * Song objects use the widely used "saavn.dev" shape:
 *   { id, name, artists:{primary:[{id,name}]}, album:{id,name}, year, duration,
 *     language, image:[{quality,url}], downloadUrl:[{quality,url}] }
 *
 *   ?action=search&q=…&page=1&limit=30   → { success, data:{ total, start, results:[Song] } }
 *   ?action=song&id=a,b,c               → { success, data:[Song] }
 *   ?action=search-all&q=…               → { success, data:{ albums, artists, playlists } }
 *   ?action=album&id=…                   → { success, data:{ …Collection, songs } }
 *   ?action=playlist&id=…&page=1         → { success, data:{ …Collection, songs, total } }
 *   ?action=artist&id=…&page=0           → { success, data:{ …Collection, songs, albums, total, lastPage } }
 *   ?action=suggest&id=a,b&limit=20      → { success, data:[Song] }   (similar songs)
 *   ?action=trending&lang=hindi          → { success, data:[Song] }
 *   ?action=home                         → { success, data:{ charts, newAlbums, playlists, trending } }
 */
import type { VercelResponse } from '@vercel/node';
import forge from 'node-forge';
import { HttpError, handle, q } from './_lib/http.js';

const SAAVN = 'https://www.jiosaavn.com/api.php';
// Public wrappers (jiosavan-api2.vercel.app, saavn.dev) went offline in 2026, so
// there is no third-party fallback: we talk to JioSaavn directly with retries.
const FALLBACKS: string[] = [];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// ─── Upstream ─────────────────────────────────────────────────────────────────

async function saavn(call: string, params: Record<string, string | number>, ctx = 'web6dot0'): Promise<Any> {
  const qs = new URLSearchParams({
    __call: call, _format: 'json', _marker: '0', api_version: '4', ctx,
    ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
  });
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(`${SAAVN}?${qs}`, {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) throw new Error(`JioSaavn ${r.status}`);
      const text = await r.text();
      return JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

async function fallback(path: string): Promise<Any | null> {
  for (const base of FALLBACKS) {
    try {
      const r = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } });
      if (!r.ok) continue;
      const j = (await r.json()) as Any;
      if (j?.success) return j;
    } catch { /* try next */ }
  }
  return null;
}

// ─── Mapping ──────────────────────────────────────────────────────────────────

const ENTITIES: Record<string, string> = { '&quot;': '"', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&#039;': "'", '&#39;': "'", '&apos;': "'", '&nbsp;': ' ' };
const decode = (s: unknown) => String(s ?? '')
  .replace(/&(quot|amp|lt|gt|#0?39|apos|nbsp);/g, m => ENTITIES[m] ?? m)
  .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '') // invisible joiners JioSaavn sometimes adds
  .trim();

function images(url: unknown) {
  const u = String(url ?? '').replace(/^http:/, 'https:');
  // JioSaavn's grey "default" artwork means there is no real image
  if (!u || /\/_i\/3\.0\/.*default/i.test(u)) return [];
  const re = /\d{2,3}x\d{2,3}/;
  if (!re.test(u)) return [{ quality: '500x500', url: u }];
  return ['50x50', '150x150', '500x500'].map(quality => ({ quality, url: u.replace(re, quality) }));
}

function decryptUrl(enc: string): string {
  if (!enc) return '';
  try {
    const d = forge.cipher.createDecipher('DES-ECB', forge.util.createBuffer('38346591'));
    d.start({ iv: forge.util.createBuffer('') });
    d.update(forge.util.createBuffer(forge.util.decode64(enc)));
    d.finish();
    return d.output.getBytes().replace(/^http:/, 'https:');
  } catch {
    return '';
  }
}

function downloadUrls(enc: string, has320: boolean) {
  const base = decryptUrl(enc);
  if (!base) return [];
  const qualities: Array<[string, string]> = [['12kbps', '_12'], ['48kbps', '_48'], ['96kbps', '_96'], ['160kbps', '_160']];
  if (has320) qualities.push(['320kbps', '_320']);
  return qualities.map(([quality, suffix]) => ({ quality, url: base.replace(/_(12|48|96|160|320)\./, `${suffix}.`) }));
}

function mapSong(s: Any) {
  if (!s || s.type !== 'song') return null;
  const mi = s.more_info ?? {};
  const downloadUrl = downloadUrls(mi.encrypted_media_url ?? '', mi['320kbps'] === 'true');
  if (!downloadUrl.length) return null;
  const primary = (mi.artistMap?.primary_artists ?? []) as Any[];
  const subtitleArtist = decode(String(s.subtitle ?? '').split(' - ')[0]);
  return {
    id: s.id,
    name: decode(s.title),
    type: 'song',
    year: s.year ?? '',
    duration: Number(mi.duration) || 0,
    language: s.language ?? '',
    explicitContent: s.explicit_content === '1',
    hasLyrics: mi.has_lyrics === 'true',
    album: { id: mi.album_id ?? '', name: decode(mi.album) },
    artists: {
      primary: primary.length
        ? primary.map(a => ({ id: a.id, name: decode(a.name), image: images(a.image) }))
        : [{ id: '', name: subtitleArtist || 'Unknown' }],
    },
    image: images(s.image),
    downloadUrl,
  };
}

const songs = (list: unknown) => (Array.isArray(list) ? list : []).map(mapSong).filter(Boolean);

function mapCollection(x: Any) {
  return {
    id: String(x.id ?? x.artistId ?? ''),
    type: x.type ?? 'playlist',
    name: decode(x.title ?? x.name),
    subtitle: decode(x.subtitle ?? x.description ?? x.more_info?.artist_name ?? ''),
    year: x.year ?? '',
    songCount: Number(x.more_info?.song_count ?? x.list_count ?? 0) || undefined,
    image: images(x.image),
  };
}

// ─── Handler ──────────────────────────────────────────────────────────────────

function cache(res: VercelResponse, seconds: number) {
  res.setHeader('Cache-Control', `public, max-age=60, s-maxage=${seconds}, stale-while-revalidate=86400`);
}

const clamp = (v: string, d: number, min: number, max: number) => Math.min(max, Math.max(min, Number(v) || d));

/**
 * No third-party branding in anything shown to users: chart / playlist
 * subtitles like "JioSaavn" become "Vibify". URLs, ids and the internal
 * `provider` field are left alone.
 */
const BRAND_RE = /\b(?:jio\s*)?saavn\b/gi;
function unbrand(v: unknown, key = ''): unknown {
  if (typeof v === 'string') {
    if (key === 'provider' || key === 'id' || v.includes('://') || !/saavn/i.test(v)) return v;
    return v.replace(BRAND_RE, 'Vibify').replace(/\bVibify(\s+Vibify)+\b/g, 'Vibify');
  }
  if (Array.isArray(v)) return v.map(x => unbrand(x));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = unbrand(x, k);
    return out;
  }
  return v;
}

export default handle(async (req, res) => {
  const action = q(req, 'action');
  const sendJson = res.json.bind(res);
  res.json = ((body: unknown) => sendJson(unbrand(body))) as typeof res.json;

  switch (action) {
    case 'search': {
      const query = q(req, 'q') || q(req, 'query');
      if (!query.trim()) throw new HttpError(400, 'q required');
      const page = clamp(q(req, 'page'), 1, 1, 200);
      const limit = clamp(q(req, 'limit'), 30, 1, 50);
      try {
        const r = await saavn('search.getResults', { q: query, p: page, n: limit });
        cache(res, 3600);
        res.status(200).json({ success: true, data: { total: Number(r.total) || 0, start: Number(r.start) || 0, results: songs(r.results) } });
      } catch {
        const fb = await fallback(`/search/songs?query=${encodeURIComponent(query)}&page=${page}&limit=${limit}`);
        if (!fb) throw new HttpError(502, 'Music service unavailable');
        cache(res, 600);
        res.status(200).json(fb);
      }
      return;
    }

    case 'song': {
      const ids = q(req, 'id').split(',').map(s => s.trim()).filter(Boolean).slice(0, 50);
      if (!ids.length) throw new HttpError(400, 'id required');
      try {
        const r = await saavn('song.getDetails', { pids: ids.join(',') });
        const list = Array.isArray(r.songs) ? r.songs : Object.values(r).filter((v: Any) => v?.type === 'song');
        cache(res, 3600);
        res.status(200).json({ success: true, data: songs(list) });
      } catch {
        const fb = await fallback(`/songs?ids=${encodeURIComponent(ids.join(','))}`);
        if (!fb) throw new HttpError(502, 'Music service unavailable');
        res.status(200).json(fb);
      }
      return;
    }

    case 'search-all': {
      const query = q(req, 'q');
      if (!query.trim()) throw new HttpError(400, 'q required');
      const [albums, artists, playlists] = await Promise.all([
        saavn('search.getAlbumResults', { q: query, p: 1, n: 12 }).catch(() => ({})),
        saavn('search.getArtistResults', { q: query, p: 1, n: 12 }).catch(() => ({})),
        saavn('search.getPlaylistResults', { q: query, p: 1, n: 12 }).catch(() => ({})),
      ]);
      const list = (x: Any) => (Array.isArray(x.results) ? x.results : []).map(mapCollection);
      // Drop "A & B" / "A|B" combo pseudo-artists without a photo; keep real artist pages
      const allArtists = list(artists);
      // Artists without a photo are kept only when their name matches the query
      // (drops the long tail of unrelated / combo pseudo-artists)
      const tokens = query.toLowerCase().split(/\s+/).filter(t => t.length >= 3);
      const nameMatches = (n: string) => tokens.some(t => n.toLowerCase().includes(t));
      const seenArtist = new Map<string, ReturnType<typeof mapCollection>>();
      for (const a of allArtists) {
        if (!a.image.length && (/[&|,]/.test(a.name) || !nameMatches(a.name))) continue;
        const key = a.name.toLowerCase().replace(/\s+/g, ' ').trim();
        const prev = seenArtist.get(key);
        // Same name twice → keep the one that has a photo
        if (!prev || (!prev.image.length && a.image.length)) seenArtist.set(key, a);
      }
      const realArtists = [...seenArtist.values()];
      cache(res, 3600);
      res.status(200).json({ success: true, data: { albums: list(albums), artists: realArtists, playlists: list(playlists) } });
      return;
    }

    case 'album': {
      const r = await saavn('content.getAlbumDetails', { albumid: q(req, 'id') });
      if (!r?.id) throw new HttpError(404, 'Album not found');
      cache(res, 21600);
      res.status(200).json({ success: true, data: { ...mapCollection(r), type: 'album', songs: songs(r.list), total: Number(r.list_count) || 0 } });
      return;
    }

    case 'playlist': {
      const page = clamp(q(req, 'page'), 1, 1, 100);
      const r = await saavn('playlist.getDetails', { listid: q(req, 'id'), n: 50, p: page });
      if (!r?.id) throw new HttpError(404, 'Playlist not found');
      cache(res, 3600);
      const total = Number(r.list_count) || 0;
      res.status(200).json({
        success: true,
        data: { ...mapCollection(r), type: 'playlist', songs: songs(r.list), total, lastPage: page * 50 >= total },
      });
      return;
    }

    case 'artist': {
      const id = q(req, 'id');
      const page = clamp(q(req, 'page'), 0, 0, 500);
      if (page === 0) {
        const r = await saavn('artist.getArtistPageDetails', { artistId: id, n_song: 50, n_album: 30, page: 0, category: '', sort_order: '' });
        if (!r?.artistId) throw new HttpError(404, 'Artist not found');
        cache(res, 21600);
        res.status(200).json({
          success: true,
          data: {
            id: r.artistId, type: 'artist', name: decode(r.name), subtitle: decode(r.subtitle),
            image: images(r.image),
            songs: songs(Array.isArray(r.topSongs) ? r.topSongs : r.topSongs?.songs),
            albums: (Array.isArray(r.topAlbums) ? r.topAlbums : []).map(mapCollection),
            singles: (Array.isArray(r.singles) ? r.singles : []).map(mapCollection),
            lastPage: false,
          },
        });
        return;
      }
      // JioSaavn pages artist catalogs ~10 songs at a time (newest first);
      // fetch 5 upstream pages per request so "load more" brings ~50 songs.
      const PER = 5;
      const upstream = await Promise.all(
        Array.from({ length: PER }, (_, i) =>
          saavn('artist.getArtistMoreSong', { artistId: id, page: (page - 1) * PER + i + 1, category: 'latest', sort_order: 'desc' })
            .catch(() => null)),
      );
      const pages = upstream.filter(Boolean) as Any[];
      const all = pages.flatMap(r => (Array.isArray(r.topSongs?.songs) ? r.topSongs.songs : []));
      const seen = new Set<string>();
      const unique = songs(all).filter(s => s && !seen.has(s.id) && seen.add(s.id));
      cache(res, 21600);
      res.status(200).json({
        success: true,
        data: {
          id, type: 'artist', songs: unique,
          total: Number(pages[0]?.topSongs?.total) || 0,
          lastPage: !all.length || pages.some(r => r.topSongs?.last_page === true),
        },
      });
      return;
    }

    case 'suggest': {
      // "Song radio": JioSaavn station seeded with one or more songs → similar songs
      const ids = q(req, 'id').split(',').map(x => x.trim()).filter(Boolean).slice(0, 5);
      if (!ids.length) throw new HttpError(400, 'id required');
      const limit = clamp(q(req, 'limit'), 20, 1, 40);
      const st = await saavn('webradio.createEntityStation', { entity_id: JSON.stringify(ids), entity_type: 'queue' }, 'android');
      if (!st?.stationid) throw new HttpError(502, 'No suggestions');
      const r = await saavn('webradio.getSong', { stationid: st.stationid, k: limit, next: 1 }, 'android');
      const list = Object.values(r ?? {}).map((v: Any) => v?.song).filter(Boolean);
      const seed = new Set(ids);
      cache(res, 21600);
      res.status(200).json({ success: true, data: songs(list).filter(x => x && !seed.has(x.id)) });
      return;
    }

    case 'trending': {
      const lang = (q(req, 'lang') || 'hindi').replace(/[^a-z,]/gi, '');
      const r = await saavn('content.getTrending', { entity_type: 'song', entity_language: lang });
      cache(res, 1800);
      res.status(200).json({ success: true, data: songs(r) });
      return;
    }

    case 'home': {
      const r = await saavn('webapi.getLaunchData', {});
      const pick = (k: string, n = 20) => (Array.isArray(r[k]) ? r[k] : []).slice(0, n).map(mapCollection);
      cache(res, 1800);
      res.status(200).json({
        success: true,
        data: { charts: pick('charts'), newAlbums: pick('new_albums'), playlists: pick('top_playlists'), trending: pick('new_trending') },
      });
      return;
    }

    default:
      throw new HttpError(400, 'Unknown action');
  }
}, 'GET, OPTIONS');

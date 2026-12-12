/**
 * JioSaavn client — full A–Z catalog.
 *
 * Primary source: Vibify's own /api/saavn (talks to JioSaavn directly,
 * CDN-cached). Fallback: public wrapper jiosavan-api2.vercel.app, so search
 * keeps working even if our function is unreachable.
 *
 * Perf additions:
 * - In-flight deduplication: identical concurrent calls share one Promise.
 *   HomeView fires 10+ parallel searchSongs() calls on mount — without this,
 *   each hits the API independently. With it, 10 identical calls = 1 request.
 * - AbortController support: callers can cancel stale requests.
 */

import type { Song } from './types';
import { getSettings } from './settings';
import { searchJamendo, getTrendingJamendo, getJamendoTrackUrl, isJamendoId } from './jamendo';

const OWN_API = '/api/saavn';
const YEAR = new Date().getFullYear();

// ─── Types ───────────────────────────────────────────────────────────────────

type DownloadUrl = { quality: string; url: string };

type ApiSong = {
  id: string;
  name: string;
  artists: { primary: Array<{ name: string }> };
  album: { name: string };
  year: string;
  duration: number;
  language: string;
  image: Array<{ quality: string; url: string }>;
  downloadUrl: DownloadUrl[];
};

type SearchResponse = {
  success: boolean;
  data: { results: ApiSong[] };
};

type SongResponse = {
  success: boolean;
  data: ApiSong[];
};

// ─── In-flight deduplication ──────────────────────────────────────────────────
// Key → pending Promise. If two callers ask for the same query at the same
// time, they both wait on the same network request instead of firing two.
const _inFlight = new Map<string, Promise<Song[]>>();

function withDedup(key: string, fn: () => Promise<Song[]>): Promise<Song[]> {
  const existing = _inFlight.get(key);
  if (existing) return existing;
  const p = fn().finally(() => _inFlight.delete(key));
  _inFlight.set(key, p);
  return p;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function decodeHtml(raw: string): string {
  return raw
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .trim();
}

function cleanTitle(raw: string): string {
  let t = decodeHtml(raw);
  t = t.replace(/\s*[(]From\s+[^)]*[)]/gi, '');
  t = t.replace(/\s*[(](?:Remix|Remastered|Official|Lyrical?|Audio|Video|Full Song|HD|4K|feat\.?|ft\.?)[^)]*[)]/gi, '');
  return t.replace(/\s{2,}/g, ' ').trim();
}

/** Pick best audio URL based on user quality setting */
function pickUrl(downloadUrl: DownloadUrl[]): string {
  if (!downloadUrl?.length) return '';
  const { audioQuality, dataSaver } = getSettings();

  type ConnectionInfo = { effectiveType?: string; saveData?: boolean };
  const conn = (navigator as unknown as { connection?: ConnectionInfo }).connection;
  const slowNetwork = conn?.effectiveType === 'slow-2g' || conn?.effectiveType === '2g' || conn?.saveData;

  const wantQuality = dataSaver || slowNetwork ? '96kbps' : `${audioQuality}kbps`;

  // Try exact match first, then fallback down
  const order = ['320kbps', '160kbps', '96kbps', '48kbps', '12kbps'];
  const wantIdx = order.indexOf(wantQuality);
  const candidates = order.slice(Math.max(0, wantIdx));

  for (const q of candidates) {
    const found = downloadUrl.find(d => d.quality === q);
    if (found?.url) return found.url;
  }
  // Last resort — any available
  return downloadUrl[downloadUrl.length - 1]?.url ?? '';
}

/** Map an ApiSong to our internal Song type */
function mapSong(s: ApiSong): Song | null {
  const src = pickUrl(s.downloadUrl);
  if (!src) return null;

  // Show up to 3 primary artists ("Mithoon, Arijit Singh") instead of only the first
  const names = (s.artists?.primary ?? []).map(a => decodeHtml(a.name)).filter(Boolean);
  const artist = names.length ? [...new Set(names)].slice(0, 3).join(', ') : 'Unknown';
  const hash = s.id.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
  const image500 = s.image?.find(i => i.quality === '500x500')?.url
    ?? s.image?.[s.image.length - 1]?.url
    ?? '';

  const lang = s.language?.toLowerCase() ?? '';
  const genre = lang === 'hindi' ? 'Hindi'
    : lang === 'english' ? 'English'
    : lang === 'punjabi' ? 'Punjabi'
    : lang === 'korean' ? 'K-Pop'
    : lang === 'tamil' ? 'Tamil'
    : lang === 'telugu' ? 'Telugu'
    : lang || 'Other';

  return {
    id: s.id,
    title: cleanTitle(s.name),
    artist,
    album: cleanTitle(s.album?.name ?? ''),
    year: parseInt(s.year, 10) || new Date().getFullYear(),
    duration: s.duration ?? 0,
    hue: hash % 360,
    hue2: (hash * 7) % 360,
    src,
    genre,
    imageUrl: image500,
    provider: 'saavn' as const,
  };
}

// ─── Duplicates & compilations ──────────────────────────────────────────────
// JioSaavn lists the same recording many times: on its own film/album and in
// compilations ("Best of 2026", "Bollywood Monsoon", "Romantic Hits"…), which
// also carry the compilation's cover instead of the song's own artwork.

const COMPILATION_RE = /\b(best of|greatest|hits|top\s?\d+|collection|jukebox|vol\.?\s?\d|volume|mashup|monsoon|romantic|party|love songs|songs|playlist|chartbusters|superhits|evergreen|non.?stop|world music|music day|(?:19|20)\d\d)\b/i;

/** True when a song's album looks like a various-artists compilation. */
export function isCompilation(s: Song): boolean {
  const album = (s.album || '').toLowerCase();
  if (!album) return false;
  if (album === s.title.toLowerCase()) return false;
  return COMPILATION_RE.test(album);
}

const baseTitle = (t: string) => t.toLowerCase()
  .replace(/\s*[([].*?[)\]]/g, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .trim();
const artistSet = (a: string) => new Set(a.toLowerCase().split(',').map(x => x.trim()).filter(Boolean));

/**
 * Remove duplicate songs: same id, or same title by (any of) the same artists.
 * When a song appears twice, the version from its original album wins over a
 * compilation copy, so the song shows its own artwork.
 */
export function dedupeSongs(songs: Song[]): Song[] {
  const out: Song[] = [];
  const ids = new Set<string>();
  const byTitle = new Map<string, number[]>();
  for (const s of songs) {
    if (ids.has(s.id)) continue;
    ids.add(s.id);
    const key = baseTitle(s.title);
    const artists = artistSet(s.artist);
    const twinIdx = (byTitle.get(key) ?? []).find(i => {
      const o = out[i];
      const oa = artistSet(o.artist);
      return [...artists].some(a => oa.has(a)) || (s.duration > 0 && Math.abs(o.duration - s.duration) <= 2);
    });
    if (twinIdx !== undefined) {
      if (isCompilation(out[twinIdx]) && !isCompilation(s)) out[twinIdx] = s;
      continue;
    }
    byTitle.set(key, [...(byTitle.get(key) ?? []), out.length]);
    out.push(s);
  }
  return out;
}

/** Originals first, compilation copies last (stable). */
export function originalsFirst(songs: Song[]): Song[] {
  return [...songs.filter(s => !isCompilation(s)), ...songs.filter(isCompilation)];
}

const dedupSongs = dedupeSongs;

// ─── Core fetch functions ────────────────────────────────────────────────────

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T | null> {
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal });
  if (!res.ok) return null;
  return (await res.json()) as T;
}

/** Try our own API first, then the public wrapper. */
async function withFallback<T>(own: string, fallback: string | null, signal?: AbortSignal): Promise<T | null> {
  try {
    const r = await getJson<T & { success?: boolean }>(`${OWN_API}${own}`, signal);
    if (r && r.success !== false) return r;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
  }
  // Public wrappers went offline in 2026; our own /api/saavn is the source.
  void fallback;
  return null;
}

const mapAll = (list: ApiSong[] | undefined) =>
  (list ?? []).map(s => mapSong(s)).filter((s): s is Song => s !== null && !!s.src);

type PageResult = { songs: Song[]; total: number };

/** One page of JioSaavn song search results (page is 1-based). */
async function searchSaavnPage(query: string, page: number, limit: number, signal?: AbortSignal): Promise<PageResult> {
  try {
    const q = encodeURIComponent(query);
    const json = await withFallback<SearchResponse & { data: { total?: number } }>(
      `?action=search&q=${q}&page=${page}&limit=${limit}`,
      `/search/songs?query=${q}&page=${page}&limit=${limit}`,
      signal,
    );
    if (!json?.success) return { songs: [], total: 0 };
    return { songs: mapAll(json.data.results), total: Number(json.data.total) || 0 };
  } catch {
    return { songs: [], total: 0 };
  }
}

async function searchSaavnSongs(query: string, limit = 20, signal?: AbortSignal): Promise<Song[]> {
  return (await searchSaavnPage(query, 1, Math.min(limit, 50), signal)).songs;
}

/** Fetch song details by ID */
async function fetchSongById(id: string): Promise<Song | null> {
  try {
    const json = await withFallback<SongResponse>(`?action=song&id=${encodeURIComponent(id)}`, `/songs/${id}`);
    if (!json?.success || !json.data?.length) return null;
    return mapSong(json.data[0]);
  } catch {
    return null;
  }
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Search songs — JioSaavn + Jamendo in parallel.
 * Identical concurrent calls are deduplicated to a single in-flight request.
 * Pass an AbortSignal to cancel on unmount / stale query.
 */
export function searchSongs(query: string, limit = 20, signal?: AbortSignal): Promise<Song[]> {
  if (!query.trim()) return Promise.resolve([]);
  // Dedup key includes limit so different page sizes get separate requests
  const key = `search:${query.trim().toLowerCase()}:${limit}`;
  return withDedup(key, async () => {
    const saavn = await searchSaavnSongs(query, limit, signal);
    // Jamendo (free indie catalog) only fills in when JioSaavn has almost nothing
    if (saavn.length >= 5) return dedupSongs(saavn);
    const jamendo = await searchJamendo(query, limit).catch(() => [] as Song[]);
    return dedupSongs([...saavn, ...jamendo]);
  });
}

/** Trending songs — JioSaavn's live chart */
export function getTrendingSongs(limit = 20): Promise<Song[]> {
  const key = `trending:${limit}`;
  return withDedup(key, async () => {
    const chart = await getTrending('hindi');
    const list = chart.length ? chart.slice(0, limit) : await searchSaavnSongs(`trending hindi songs ${YEAR}`, limit);
    if (list.length) return dedupSongs(list);
    return getTrendingJamendo(limit).catch(() => [] as Song[]); // last resort
  });
}

/** New releases — fresh Hindi, Punjabi and English songs from JioSaavn */
export function getNewReleases(limit = 20): Promise<Song[]> {
  const key = `releases:${limit}`;
  return withDedup(key, async () => {
    const per = Math.ceil(limit / 2);
    const [hindi, punjabi, english] = await Promise.all([
      searchSaavnSongs(`new hindi songs ${YEAR}`, per),
      searchSaavnSongs(`new punjabi songs ${YEAR}`, Math.ceil(per / 2)),
      searchSaavnSongs(`latest english songs ${YEAR}`, Math.ceil(per / 2)),
    ]);
    // interleave so the shelf isn't one language block after another
    const mixed: Song[] = [];
    for (let i = 0; i < per; i++) [hindi[i], punjabi[i], english[i]].forEach(s => s && mixed.push(s));
    return dedupSongs(mixed).slice(0, limit);
  });
}

/** Top songs by artist */
export function getArtistSongs(artistName: string, limit = 10): Promise<Song[]> {
  const key = `artist:${artistName.toLowerCase()}:${limit}`;
  return withDedup(key, async () => {
    const saavn = await searchSaavnSongs(artistName, limit);
    if (saavn.length >= 3) return dedupSongs(saavn);
    const jamendo = await searchJamendo(artistName, limit).catch(() => [] as Song[]);
    return dedupSongs([...saavn, ...jamendo]);
  });
}

/**
 * Prefer songs with their own artwork: originals first, and songs whose cover
 * already appeared earlier in the list (same compilation art) pushed to the end.
 */
export function uniqueArt(list: Song[]): Song[] {
  const seen = new Set<string>();
  const fresh: Song[] = [];
  const repeats: Song[] = [];
  for (const s of originalsFirst(list)) {
    const key = s.imageUrl?.replace(/\d{2,3}x\d{2,3}/, '') ?? s.id;
    if (seen.has(key)) repeats.push(s); else { seen.add(key); fresh.push(s); }
  }
  return [...fresh, ...repeats];
}

/** Single song by JioSaavn song ID */
export async function getSongDetails(songId: string): Promise<Song | null> {
  return fetchSongById(songId);
}

/** Refresh Jamendo URLs — src may expire */
export async function refreshJamendoUrls(songs: Song[]): Promise<Song[]> {
  const jmSongs = songs.filter(s => isJamendoId(s.id) && (!s.src || s.src.length === 0));
  if (!jmSongs.length) return songs;

  const refreshed = await Promise.all(
    jmSongs.map(async (song) => {
      const freshUrl = await getJamendoTrackUrl(song.id);
      return freshUrl ? { ...song, src: freshUrl } : song;
    }),
  );

  const refreshedIds = new Set(refreshed.map(s => s.id));
  return [...refreshed, ...songs.filter(s => !refreshedIds.has(s.id))];
}

// ─── A–Z catalog: paging, albums, artists, playlists ─────────────────────────

/**
 * Song search with paging, for "load more" / infinite scroll.
 * `total` is how many songs JioSaavn has for the query.
 */
export function searchSongsPage(query: string, page: number, limit = 30, signal?: AbortSignal): Promise<PageResult> {
  if (!query.trim()) return Promise.resolve({ songs: [], total: 0 });
  return searchSaavnPage(query, page, limit, signal);
}

export type CollectionKind = 'album' | 'playlist' | 'artist';

export type Collection = {
  id: string;
  type: CollectionKind;
  name: string;
  subtitle: string;
  imageUrl: string;
  year?: string;
  songCount?: number;
};

export type CollectionDetails = Collection & {
  songs: Song[];
  albums?: Collection[];
  total?: number;
  lastPage?: boolean;
};

type ApiCollection = {
  id: string; type: string; name: string; subtitle?: string; year?: string; songCount?: number;
  image?: Array<{ quality: string; url: string }>;
};

function mapCollection(c: ApiCollection): Collection | null {
  if (!c?.id) return null;
  const type = (c.type === 'album' || c.type === 'artist' ? c.type : 'playlist') as CollectionKind;
  return {
    id: c.id,
    type,
    name: decodeHtml(c.name ?? ''),
    subtitle: decodeHtml(c.subtitle ?? ''),
    imageUrl: c.image?.find(i => i.quality === '500x500')?.url ?? c.image?.[c.image.length - 1]?.url ?? '',
    year: c.year,
    songCount: c.songCount,
  };
}

const mapCollections = (list?: ApiCollection[]) =>
  (list ?? []).map(mapCollection).filter((c): c is Collection => c !== null);

const _collCache = new Map<string, Promise<unknown>>();
function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const hit = _collCache.get(key) as Promise<T> | undefined;
  if (hit) return hit;
  const p = fn().catch(err => { _collCache.delete(key); throw err; });
  _collCache.set(key, p);
  return p;
}

/** Albums, artists and playlists matching a query. */
export function searchCollections(query: string): Promise<{ albums: Collection[]; artists: Collection[]; playlists: Collection[] }> {
  const empty = { albums: [], artists: [], playlists: [] };
  if (!query.trim()) return Promise.resolve(empty);
  return cached(`all:${query.trim().toLowerCase()}`, async () => {
    const r = await withFallback<{ success: boolean; data: Record<string, ApiCollection[]> }>(
      `?action=search-all&q=${encodeURIComponent(query)}`, null);
    if (!r?.success) return empty;
    return { albums: mapCollections(r.data.albums), artists: mapCollections(r.data.artists), playlists: mapCollections(r.data.playlists) };
  }).catch(() => empty);
}

/** Album / playlist / artist with its songs. `page` continues long lists. */
export async function getCollection(kind: CollectionKind, id: string, page?: number): Promise<CollectionDetails | null> {
  const p = page ?? (kind === 'artist' ? 0 : 1);
  return cached(`${kind}:${id}:${p}`, async () => {
    const r = await withFallback<{ success: boolean; data: ApiCollection & { songs: ApiSong[]; albums?: ApiCollection[]; singles?: ApiCollection[]; total?: number; lastPage?: boolean } }>(
      `?action=${kind}&id=${encodeURIComponent(id)}&page=${p}`, null);
    if (!r?.success) return null;
    const base = mapCollection({ ...r.data, type: kind, name: r.data.name ?? '' });
    return {
      ...(base ?? { id, type: kind, name: '', subtitle: '', imageUrl: '' }),
      songs: mapAll(r.data.songs),
      albums: [...mapCollections(r.data.albums), ...mapCollections(r.data.singles)],
      total: r.data.total,
      lastPage: r.data.lastPage,
    };
  }).catch(() => null);
}

/** JioSaavn's live trending chart for a language (hindi, english, punjabi, …). */
export function getTrending(lang = 'hindi'): Promise<Song[]> {
  return cached(`trending:${lang}`, async () => {
    const r = await withFallback<{ success: boolean; data: ApiSong[] }>(`?action=trending&lang=${encodeURIComponent(lang)}`, null);
    return r?.success ? mapAll(r.data) : [];
  }).catch(() => []);
}

/** Editorial home feed: charts, new albums, top playlists. */
export function getHomeFeed(): Promise<{ charts: Collection[]; newAlbums: Collection[]; playlists: Collection[]; trending: Collection[] }> {
  const empty = { charts: [], newAlbums: [], playlists: [], trending: [] };
  return cached('home', async () => {
    const r = await withFallback<{ success: boolean; data: Record<string, ApiCollection[]> }>('?action=home', null);
    if (!r?.success) return empty;
    return {
      charts: mapCollections(r.data.charts),
      newAlbums: mapCollections(r.data.newAlbums),
      playlists: mapCollections(r.data.playlists),
      trending: mapCollections(r.data.trending),
    };
  }).catch(() => empty);
}

/**
 * Songs similar to the given seed songs (JioSaavn song radio).
 * Seeds should be JioSaavn song ids (Jamendo ids are ignored).
 */
export function getSuggestions(seedIds: string[], limit = 20): Promise<Song[]> {
  const ids = [...new Set(seedIds.filter(id => id && !isJamendoId(id)))].slice(0, 5);
  if (!ids.length) return Promise.resolve([]);
  return cached(`suggest:${ids.join(',')}:${limit}`, async () => {
    const r = await withFallback<{ success: boolean; data: ApiSong[] }>(
      `?action=suggest&id=${encodeURIComponent(ids.join(','))}&limit=${limit}`, null);
    return r?.success ? dedupeSongs(mapAll(r.data)) : [];
  }).catch(() => []);
}

/**
 * Swap compilation copies for the song's original release (own artwork),
 * by searching "<title> <artist>" and picking the same song from its real album.
 * Only the first `max` compilation songs are looked up (results are CDN-cached).
 */
export async function resolveOriginals(list: Song[], max = 8): Promise<Song[]> {
  const targets = list.filter(isCompilation).slice(0, max);
  if (!targets.length) return list;
  const swaps = new Map<string, Song>();
  await Promise.all(targets.map(async (s) => {
    const firstArtist = s.artist.split(',')[0].trim();
    const found = await searchSaavnSongs(`${baseTitle(s.title)} ${firstArtist}`, 10).catch(() => [] as Song[]);
    const want = baseTitle(s.title);
    const artists = artistSet(s.artist);
    const original = found.find(f =>
      !isCompilation(f) && baseTitle(f.title) === want &&
      [...artistSet(f.artist)].some(a => artists.has(a)));
    if (original) swaps.set(s.id, original);
  }));
  return dedupeSongs(list.map(s => swaps.get(s.id) ?? s));
}

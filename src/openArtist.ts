import type { View } from './types';
import { searchCollections } from './saavn';

/**
 * Open an artist's own page (songs, albums) by name. Falls back to a search
 * for the name when JioSaavn has no matching artist page.
 */
export async function openArtist(name: string, navigate: (v: View) => void) {
  const primary = name.split(/,|&| x | feat\.? /i)[0].trim() || name;
  try {
    const { artists } = await searchCollections(primary);
    const match = artists.find(a => a.name.toLowerCase() === primary.toLowerCase()) ?? artists[0];
    if (match) {
      navigate({ name: 'collection', kind: 'artist', id: match.id, title: match.name });
      return;
    }
  } catch { /* fall through */ }
  navigate({ name: 'search' });
  setTimeout(() => window.dispatchEvent(new CustomEvent('vibify-search', { detail: primary })), 180);
}

import type { Song } from './catalog.js';

/** Apple's 30-second preview of the song, or null when there is none to be had. */
export async function getPreviewUrl(
  song: Song,
  fetchFn: typeof fetch = fetch,
): Promise<string | null> {
  try {
    const res = await fetchFn(
      `https://itunes.apple.com/lookup?id=${song.appleTrackId}&country=IN`,
      { signal: AbortSignal.timeout(5000) },
    );
    if (!res.ok) return null;
    const body = (await res.json()) as { results?: { previewUrl?: unknown }[] };
    const url = body.results?.[0]?.previewUrl;
    return typeof url === 'string' ? url : null;
  } catch {
    return null;
  }
}

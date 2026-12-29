import type { Song } from './catalog.js';

/** Apple's preview URL by track id. Tracks without one, or not reachable, are left out. */
export type PreviewLookup = (songs: Song[]) => Promise<Map<number, string>>;

/** One lookup takes many ids, so a whole catalog costs one or two requests. */
const IDS_PER_REQUEST = 150;
/** Apple allows about 20 requests a minute. */
const REQUESTS_PER_MINUTE = 15;
const REMEMBER_MS = 6 * 60 * 60_000;

/** Looks up Apple's 30-second previews, remembering them. Share one across the server. */
export function createPreviewLookup({
  fetchFn = fetch,
  now = Date.now,
}: {
  fetchFn?: typeof fetch;
  now?: () => number;
} = {}): PreviewLookup {
  const cache = new Map<number, { url: string | null; until: number }>();
  let recent: number[] = [];
  let queue: Promise<void> = Promise.resolve();

  async function ask(ids: number[]) {
    recent = recent.filter((at) => now() - at < 60_000);
    if (recent.length >= REQUESTS_PER_MINUTE) return;
    recent.push(now());
    try {
      const res = await fetchFn(`https://itunes.apple.com/lookup?id=${ids.join(',')}&country=IN`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return;
      const { results } = (await res.json()) as {
        results: { trackId?: number; previewUrl?: unknown }[];
      };
      const found = new Map(results.map((track) => [track.trackId, track.previewUrl]));
      for (const id of ids) {
        const url = found.get(id);
        cache.set(id, { url: typeof url === 'string' ? url : null, until: now() + REMEMBER_MS });
      }
    } catch {
      // Not remembered, so the next game asks again. An older answer stays usable.
    }
  }

  async function refresh(songs: Song[]) {
    const stale = songs
      .map((song) => song.appleTrackId)
      .filter((id) => (cache.get(id)?.until ?? 0) <= now());
    for (let i = 0; i < stale.length; i += IDS_PER_REQUEST) {
      await ask(stale.slice(i, i + IDS_PER_REQUEST));
    }
  }

  return async (songs) => {
    // One at a time, so games starting together do not ask for the same tracks twice.
    queue = queue.then(() => refresh(songs));
    await queue;
    const urls = new Map<number, string>();
    for (const { appleTrackId } of songs) {
      const url = cache.get(appleTrackId)?.url;
      if (url) urls.set(appleTrackId, url);
    }
    return urls;
  };
}

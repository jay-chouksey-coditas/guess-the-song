import type { Song } from './catalog.js';

/** Apple's preview URL by track id. Tracks without one, or not reachable, are left out. */
export type PreviewLookup = (songs: Song[]) => Promise<Map<number, string>>;

/** One lookup takes many ids, so a whole catalog costs one or two requests. */
const IDS_PER_REQUEST = 150;
/** Apple allows about 20 requests a minute. */
const REQUESTS_PER_MINUTE = 15;
const REMEMBER_MS = 6 * 60 * 60_000;
/** A track Apple left out may only be missing from that one answer. */
const REMEMBER_MISS_MS = 60_000;
const BACKOFF_MS = 5000;
/** With this share of the URLs in hand, a game need not wait for the rest. */
const ENOUGH = 0.8;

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
  let retryAt = 0;
  let refreshing: Promise<void> | undefined;

  const stale = (song: Song) => (cache.get(song.appleTrackId)?.until ?? 0) <= now();

  async function ask(ids: number[]) {
    recent = recent.filter((at) => now() - at < 60_000);
    if (now() < retryAt || recent.length >= REQUESTS_PER_MINUTE) return;
    recent.push(now());
    try {
      const res = await fetchFn(`https://itunes.apple.com/lookup?id=${ids.join(',')}&country=IN`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error('Apple refused');
      const { results } = (await res.json()) as {
        results: { trackId?: number; previewUrl?: unknown }[];
      };
      const found = new Map(
        results.flatMap(({ trackId, previewUrl }) =>
          typeof previewUrl === 'string' ? [[trackId, previewUrl] as const] : [],
        ),
      );
      // Apple sometimes answers 200 with nothing: that says nothing about the tracks.
      if (found.size === 0) throw new Error('Apple sent nothing');
      for (const id of ids) {
        const url = found.get(id);
        cache.set(
          id,
          url
            ? { url, until: now() + REMEMBER_MS }
            : // A URL once known is never forgotten.
              { url: cache.get(id)?.url ?? null, until: now() + REMEMBER_MISS_MS },
        );
      }
    } catch {
      // Nothing changes, so an older answer stays usable.
      retryAt = now() + BACKOFF_MS;
    }
  }

  async function refresh(songs: Song[]) {
    const ids = songs.filter(stale).map((song) => song.appleTrackId);
    for (let i = 0; i < ids.length; i += IDS_PER_REQUEST) {
      await ask(ids.slice(i, i + IDS_PER_REQUEST));
    }
  }

  function known(songs: Song[]) {
    const urls = new Map<number, string>();
    for (const { appleTrackId } of songs) {
      const url = cache.get(appleTrackId)?.url;
      if (url) urls.set(appleTrackId, url);
    }
    return urls;
  }

  return async (songs) => {
    if (songs.some(stale)) {
      // Shared, so that games starting together ask once. Every game asks for the
      // whole catalog, so a refresh already running covers this one.
      refreshing ??= refresh(songs)
        .catch(() => {})
        .finally(() => {
          refreshing = undefined;
        });
      if (known(songs).size < songs.length * ENOUGH) await refreshing;
    }
    return known(songs);
  };
}

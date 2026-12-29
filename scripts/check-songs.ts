/**
 * Checks every song against Apple and YouTube: `pnpm songs:check`.
 * Prints what each id points to, and exits 1 if any preview or video is missing
 * or a video does not come from a label's own channel.
 */
import { loadCatalog, type Song } from '../server/songs/catalog.js';

/** Channel names, as YouTube's oEmbed returns them. */
const OFFICIAL_CHANNELS = new Set([
  'T-Series',
  'Saregama Music',
  'YRF',
  'Sony Music India',
  'Zee Music Company',
  'Tips Official',
]);

/** Apple allows about 20 requests a minute. */
const APPLE_GAP_MS = 3200;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`${res.status} from ${new URL(url).host}`);
  return (await res.json()) as T;
}

async function checkPreview(song: Song): Promise<string> {
  const { results } = await getJson<{ results: { trackName?: string; previewUrl?: string }[] }>(
    `https://itunes.apple.com/lookup?id=${song.appleTrackId}&country=IN`,
  );
  if (!results[0]?.previewUrl) throw new Error('no Apple preview');
  return results[0].trackName ?? '';
}

async function checkVideo(song: Song): Promise<{ title: string; channel: string }> {
  const video = `https://www.youtube.com/watch?v=${song.youtubeId}`;
  const { title, author_name } = await getJson<{ title: string; author_name: string }>(
    `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(video)}`,
  );
  if (!OFFICIAL_CHANNELS.has(author_name)) throw new Error(`unofficial channel: ${author_name}`);
  return { title, channel: author_name };
}

const catalog = loadCatalog();
let failures = 0;
for (const [index, song] of catalog.entries()) {
  if (index > 0) await sleep(APPLE_GAP_MS);
  try {
    const track = await checkPreview(song);
    const video = await checkVideo(song);
    console.log(`ok   ${song.title} | ${video.channel} | Apple: ${track} | video: ${video.title}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${song.title}: ${(error as Error).message}`);
  }
}
console.log(`${catalog.length} songs checked, ${failures} failed`);
// An empty catalog has nothing wrong in it, but it is not a pass.
process.exitCode = failures > 0 || catalog.length === 0 ? 1 : 0;

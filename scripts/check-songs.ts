/**
 * Checks every song against Apple and YouTube: `pnpm songs:check`.
 * Prints what each id points to. A song with an empty youtubeId has no video yet:
 * it is counted, not failed. Exits 1 if a preview is missing, or a video that is
 * named cannot be verified as coming from a label's own channel.
 */
import { loadCatalog, type Song } from '../server/songs/catalog.js';
import { fold } from '../server/songs/match.js';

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
  let oembed: { title: string; author_name: string };
  try {
    oembed = await getJson(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(video)}`,
    );
  } catch (error) {
    // fetch() throws a TypeError or a timeout when it gets no answer at all.
    const { name, message } = error as Error;
    if (name !== 'TypeError' && name !== 'TimeoutError') throw error;
    throw new Error(`YouTube unreachable, video ${song.youtubeId} not verified (${message})`);
  }
  if (!OFFICIAL_CHANNELS.has(oembed.author_name)) {
    throw new Error(`unofficial channel: ${oembed.author_name}`);
  }
  return { title: oembed.title, channel: oembed.author_name };
}

/** Whether Apple calls the track by one of our names, whatever it adds in brackets. */
function isKnownName(track: string, song: Song): boolean {
  const name = fold(track.split(/[([]/)[0] ?? '');
  return [song.title, ...song.aliases].some((ours) => fold(ours) === name);
}

const catalog = loadCatalog();
let failures = 0;
let withoutVideo = 0;
let warnings = 0;
for (const [index, song] of catalog.entries()) {
  if (index > 0) await sleep(APPLE_GAP_MS);
  if (!song.youtubeId) withoutVideo += 1;
  try {
    const track = await checkPreview(song);
    const video = song.youtubeId ? await checkVideo(song) : undefined;
    const shown = video ? `${video.channel} | video: ${video.title}` : 'no video';
    console.log(`ok   ${song.title} | Apple: ${track} | ${shown}`);
    if (!isKnownName(track, song)) {
      warnings += 1;
      console.log(`WARN ${song.title}: Apple calls this track "${track}"`);
    }
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${song.title}: ${(error as Error).message}`);
  }
}
console.log(
  `${catalog.length} songs checked, ${failures} failed, ${withoutVideo} without a video, ${warnings} warnings`,
);
// An empty catalog has nothing wrong in it, but it is not a pass.
process.exitCode = failures > 0 || catalog.length === 0 ? 1 : 0;

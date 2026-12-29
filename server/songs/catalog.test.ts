import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadCatalog, pickSongs, type Song } from './catalog.js';
import { fold, isCorrectGuess } from './match.js';
import { createPreviewLookup } from './preview.js';

const catalog = loadCatalog();
const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

/** A repeatable stream of numbers in [0, 1). */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

describe('catalog', () => {
  it('has at least 100 songs', () => {
    expect(catalog.length).toBeGreaterThanOrEqual(100);
  });

  it.each(['id', 'title', 'appleTrackId'] as const)('has a unique %s', (key) => {
    // Titles differ by more than case and punctuation; ids are compared exactly.
    const values = catalog.map((song) => (key === 'title' ? squash(song.title) : song[key]));
    expect(new Set(values).size).toBe(catalog.length);
  });

  it('never gives two songs the same video', () => {
    const videos = catalog.map((song) => song.youtubeId).filter((id) => id !== '');
    expect(new Set(videos).size).toBe(videos.length);
  });

  it('has complete entries', () => {
    for (const song of catalog) {
      expect(Object.keys(song).sort(), song.title).toEqual(
        ['aliases', 'appleTrackId', 'film', 'id', 'title', 'year', 'youtubeId'].sort(),
      );
      expect(song.id, song.title).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(squash(song.title), song.title).not.toBe('');
      expect(song.film, song.title).not.toBe('');
      expect(song.year, song.title).toBeGreaterThanOrEqual(1950);
      expect(song.year, song.title).toBeLessThanOrEqual(2026);
      expect(Number.isInteger(song.appleTrackId) && song.appleTrackId > 0, song.title).toBe(true);
      // Empty means there is no video yet.
      expect(song.youtubeId, song.title).toMatch(/^([A-Za-z0-9_-]{11})?$/);
    }
  });

  it("never gives a song another song's name", () => {
    const owners = new Map<string, string>();
    for (const song of catalog) {
      for (const name of [song.title, ...song.aliases]) {
        const owner = owners.get(squash(name));
        expect(owner ?? song.id, name).toBe(song.id);
        owners.set(squash(name), song.id);
      }
    }
  });

  it('keeps names apart even when spellings are folded', () => {
    const owners = new Map<string, string>();
    for (const song of catalog) {
      for (const name of [song.title, ...song.aliases]) {
        const owner = owners.get(fold(name));
        expect(owner ?? song.id, name).toBe(song.id);
        owners.set(fold(name), song.id);
      }
    }
  });

  it.each([
    ['Tum Hi Ho', 'Tum Hee Ho'],
    ['Ye Kaali Kaali Aankhen', 'Yeh Kali Kali Ankhen'],
    ['Ye Kaali Kaali Aankhen', 'Ye Kali Kali Aankhein'],
    ['Aankh Marey', 'Aankh Maare'],
    ['Pyar Hua Iqrar Hua', 'Pyaar Hua Ikraar Hua'],
    ['Didi Tera Devar Deewana', 'Didi Tera Dewar Diwana'],
    ['Tujh Mein Rab Dikhta Hai', 'Tujh Me Rab'],
    ['Tujh Mein Rab Dikhta Hai', 'Tujh Mai Rab'],
    ['Chaiyya Chaiyya', 'Chaiyan Chaiyan'],
    ['Chaiyya Chaiyya', 'Chaiyya'],
    ['Chaiyya Chaiyya', 'Chaiya Chaiya'],
    ['Mehbooba Mehbooba', 'Mehbooba'],
    ['Mehbooba Mehbooba', 'Mehbuba'],
    ['Kajra Re', 'Kajra Ray'],
    ['Ilahi', 'Illahi'],
    ['Mitwa', 'Mitva'],
    ['Gerua', 'Geruwa'],
    ['Bulleya', 'Bulleh'],
    ['Tere Mast Mast Do Nain', 'Mast Mast Do Nain'],
    ['Chura Liya Hai Tumne', 'Chura Liya'],
    ['Pehli Nazar Mein', 'Pehli Nazar'],
    ['Zoobi Doobi', 'Zubi Dubi'],
    ['Hawayein', 'Hawayen'],
    ['Tere Vaaste', 'Tere Waste'],
    ['Jhoome Jo Pathaan', 'Jhume Jo Pathan'],
    ['All Izz Well', 'All Is Well'],
    ['Haule Haule', 'Hole Hole'],
    ['Raataan Lambiyan', 'Raatan Lambiya'],
    ['Gallan Goodiyaan', 'Gallan Gudiyan'],
    ['Main Hoon Na', 'Main Hu Na'],
    ['Ishq Wala Love', 'Ishq Vala Luv'],
  ])('takes %s spelt %j, and for no other song', (title, spelling) => {
    const accepted = catalog.filter((song) => isCorrectGuess(spelling, song, catalog));
    expect(accepted.map((song) => song.title)).toEqual([title]);
  });

  it('accepts every title and alias for its own song only', () => {
    for (const song of catalog) {
      for (const name of [song.title, ...song.aliases]) {
        expect(isCorrectGuess(name, song, catalog), name).toBe(true);
        expect(catalog.filter((other) => isCorrectGuess(name, other, catalog))).toEqual([song]);
      }
    }
  });
});

describe('pickSongs', () => {
  it('never repeats a song', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const picked = pickSongs(catalog, 20, seeded(seed));
      expect(new Set(picked.map((song) => song.id)).size).toBe(20);
    }
  });

  it('gives the whole catalog, once each, when asked for more', () => {
    const picked = pickSongs(catalog, catalog.length + 5, seeded(7));
    expect(new Set(picked).size).toBe(catalog.length);
    expect(picked).toHaveLength(catalog.length);
  });

  it('leaves the catalog as it was', () => {
    const before = catalog.map((song) => song.id);
    pickSongs(catalog, 30, seeded(3));
    expect(catalog.map((song) => song.id)).toEqual(before);
  });

  it('copes with a random() at the ends of its range', () => {
    for (const value of [0, 0.999999999]) {
      expect(new Set(pickSongs(catalog, 10, () => value)).size).toBe(10);
    }
  });
});

describe('preview lookup', () => {
  const songs = [{ appleTrackId: 1 }, { appleTrackId: 2 }, { appleTrackId: 3 }] as Song[];
  const url = (id: number) => `https://a.example/${id}.m4a`;
  /** Answers for every id asked, except those in `without`. */
  function apple(without: number[] = []) {
    const urls: string[] = [];
    const state = { status: 200, down: false };
    const fetchFn = (async (input: string | URL | Request) => {
      urls.push(String(input));
      if (state.down) throw new Error('offline');
      const ids = new URL(String(input)).searchParams.get('id')?.split(',').map(Number) ?? [];
      const results = ids
        .filter((id) => !without.includes(id))
        .map((id) => ({ trackId: id, previewUrl: url(id) }));
      return Response.json({ results }, { status: state.status });
    }) as typeof fetch;
    return { urls, state, fetchFn };
  }

  it('asks Apple for all the tracks in one request and remembers the answer', async () => {
    const { urls, fetchFn } = apple([2]);
    const lookup = createPreviewLookup({ fetchFn });
    const expected = new Map([
      [1, url(1)],
      [3, url(3)],
    ]);
    expect(await lookup(songs)).toEqual(expected);
    expect(await lookup(songs)).toEqual(expected);
    expect(urls).toEqual(['https://itunes.apple.com/lookup?id=1,2,3&country=IN']);
  });

  it('asks once when two games start together', async () => {
    const { urls, fetchFn } = apple();
    const lookup = createPreviewLookup({ fetchFn });
    await Promise.all([lookup(songs), lookup(songs)]);
    expect(urls).toHaveLength(1);
  });

  it('splits a long list', async () => {
    const { urls, fetchFn } = apple();
    const many = Array.from({ length: 320 }, (_, i) => ({ appleTrackId: i + 1 }) as Song);
    expect((await createPreviewLookup({ fetchFn })(many)).size).toBe(320);
    expect(urls).toHaveLength(3);
  });

  it('looks again after six hours, keeping the old answer if Apple fails', async () => {
    const { urls, state, fetchFn } = apple();
    let time = 0;
    const lookup = createPreviewLookup({ fetchFn, now: () => time });
    await lookup(songs);
    time = 6 * 60 * 60_000;
    state.down = true;
    expect((await lookup(songs)).size).toBe(3);
    expect(urls).toHaveLength(2);
  });

  it.each([
    ['an error status', { status: 403, down: false }],
    ['no answer', { status: 200, down: true }],
  ])('returns nothing and does not remember %s', async (_label, failure) => {
    const { state, fetchFn } = apple();
    const lookup = createPreviewLookup({ fetchFn });
    Object.assign(state, failure);
    expect((await lookup(songs)).size).toBe(0);
    Object.assign(state, { status: 200, down: false });
    expect((await lookup(songs)).size).toBe(3);
  });

  it('never asks more than 15 times a minute', async () => {
    const { urls, state, fetchFn } = apple();
    let time = 0;
    const lookup = createPreviewLookup({ fetchFn, now: () => time });
    state.down = true;
    for (let i = 0; i < 30; i++) await lookup(songs);
    expect(urls).toHaveLength(15);
    time = 60_000;
    await lookup(songs);
    expect(urls).toHaveLength(16);
  });
});

describe('GET /api/songs/titles', () => {
  let app: FastifyInstance;
  const build = async (env: NodeJS.ProcessEnv) => {
    app = await buildApp({ pingDb: async () => {}, env });
    return app;
  };
  afterEach(async () => {
    await app.close();
  });

  it('is 401 without sign-in', async () => {
    const res = await (await build({})).inject({ url: '/api/songs/titles' });
    expect(res.statusCode).toBe(401);
  });

  it('gives titles and nothing else', async () => {
    await build({ DEV_USER_EMAIL: 'dev@coditas.com' });
    const res = await app.inject({ url: '/api/songs/titles' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(
      catalog.map((song) => song.title).sort((a, b) => a.localeCompare(b)),
    );
  });
});

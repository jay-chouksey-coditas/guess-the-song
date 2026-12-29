import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadCatalog, pickSongs, type Song } from './catalog.js';
import { fold, isCorrectGuess } from './match.js';
import { getPreviewUrl } from './preview.js';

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

describe('getPreviewUrl', () => {
  const song = { appleTrackId: 123 } as Song;
  const answering = (body: unknown, status = 200) => {
    const urls: string[] = [];
    const fetchFn = (async (url: string | URL | Request) => {
      urls.push(String(url));
      return Response.json(body, { status });
    }) as typeof fetch;
    return { urls, fetchFn };
  };

  it("returns Apple's preview for the track", async () => {
    const { urls, fetchFn } = answering({ results: [{ previewUrl: 'https://a.example/p.m4a' }] });
    expect(await getPreviewUrl(song, fetchFn)).toBe('https://a.example/p.m4a');
    expect(urls).toEqual(['https://itunes.apple.com/lookup?id=123&country=IN']);
  });

  it.each([
    ['no track', { results: [] }, 200],
    ['no preview', { results: [{ trackName: 'x' }] }, 200],
    ['an error status', { results: [{ previewUrl: 'https://a.example/p.m4a' }] }, 403],
    ['an unexpected body', null, 200],
  ])('returns null for %s', async (_label, body, status) => {
    expect(await getPreviewUrl(song, answering(body, status).fetchFn)).toBeNull();
  });

  it('returns null when Apple cannot be reached', async () => {
    const fetchFn = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    expect(await getPreviewUrl(song, fetchFn)).toBeNull();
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

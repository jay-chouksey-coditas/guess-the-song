// Runs on PGlite (Postgres compiled to WASM), with the same migrations as the release step.
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppDeps, buildApp } from '../app.js';
import type { RoundResult } from '../game/engine.js';
import { type Db, runMigrations } from './client.js';
import { allTimeBoard, saveRound } from './results.js';

const pg = new PGlite();
const db = drizzle(pg);
const apps: FastifyInstance[] = [];

beforeAll(async () => {
  await migrate(db, { migrationsFolder: 'drizzle' });
}, 30_000);

beforeEach(async () => {
  await db.execute(sql`truncate round_scores`);
});

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

afterAll(() => pg.close());

async function build(deps: AppDeps = {}): Promise<FastifyInstance> {
  const app = await buildApp({ env: {}, webDir: 'no-such-folder', ...deps });
  apps.push(app);
  return app;
}

const signedIn = { DEV_USER_EMAIL: 'dev@coditas.com' };

type Score = RoundResult['scores'][number];
const asha = (points: number): Score => ({ email: 'asha@coditas.com', name: 'Asha', points });
const ravi = (points: number): Score => ({ email: 'ravi@coditas.com', name: 'Ravi', points });
const round = (gameId: string, number: number, ...scores: Score[]): RoundResult => ({
  gameId,
  round: number,
  scores,
});

describe('all-time board', () => {
  it('adds up totals across two games, highest first', async () => {
    await saveRound(db, round('g1', 1, asha(600), ravi(900)));
    await saveRound(db, round('g1', 2, asha(700), ravi(0)));
    await saveRound(db, round('g2', 1, asha(500)));

    expect(await allTimeBoard(db, 50)).toEqual([
      { name: 'Asha', total: 1800, games: 2, best: 1300 },
      { name: 'Ravi', total: 900, games: 1, best: 900 },
    ]);
  });

  it('best is the best single game, not the best round or the total', async () => {
    await saveRound(db, round('g1', 1, asha(1000)));
    await saveRound(db, round('g2', 1, asha(600)));
    await saveRound(db, round('g2', 2, asha(700)));

    expect(await allTimeBoard(db, 50)).toEqual([
      { name: 'Asha', total: 2300, games: 2, best: 1300 },
    ]);
  });

  it('counts a round saved twice once', async () => {
    await saveRound(db, round('g1', 1, asha(600)));
    await saveRound(db, round('g1', 1, asha(600)));

    expect(await allTimeBoard(db, 50)).toEqual([{ name: 'Asha', total: 600, games: 1, best: 600 }]);
  });

  it('keeps people with the same name apart and shows the latest name', async () => {
    const other = { email: 'asha.k@coditas.com', name: 'Asha', points: 100 };
    await saveRound(db, round('g1', 1, asha(600), other));
    await saveRound(db, round('g2', 1, { ...asha(500), name: 'Asha Rao' }));

    expect(await allTimeBoard(db, 50)).toEqual([
      { name: 'Asha Rao', total: 1100, games: 2, best: 600 },
      { name: 'Asha', total: 100, games: 1, best: 100 },
    ]);
  });

  it('returns at most the limit', async () => {
    await saveRound(db, round('g1', 1, asha(600), ravi(900)));
    expect(await allTimeBoard(db, 1)).toEqual([{ name: 'Ravi', total: 900, games: 1, best: 900 }]);
  });

  it('accepts a round with no scores', async () => {
    await saveRound(db, round('g1', 1));
    expect(await allTimeBoard(db, 50)).toEqual([]);
  });

  it('without a database, saving does nothing and the board is empty', async () => {
    await saveRound(undefined, round('g1', 1, asha(600)));
    expect(await allTimeBoard(undefined, 50)).toEqual([]);
  });
});

describe('GET /api/leaderboard', () => {
  it('is 401 without a login', async () => {
    const app = await build({ db });
    expect((await app.inject({ url: '/api/leaderboard' })).statusCode).toBe(401);
  });

  it('lists the top 50 without emails', async () => {
    const many = Array.from({ length: 51 }, (_, i) => ({
      email: `p${i}@coditas.com`,
      name: `Player ${i}`,
      points: 500 + i,
    }));
    await saveRound(db, round('g1', 1, ...many));
    const app = await build({ db, env: signedIn });
    const res = await app.inject({ url: '/api/leaderboard' });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveLength(50);
    expect(res.json()[0]).toEqual({ name: 'Player 50', total: 550, games: 1, best: 550 });
    expect(res.body).not.toContain('@');
  });

  it('is empty without a database', async () => {
    const app = await build({ env: signedIn });
    const res = await app.inject({ url: '/api/leaderboard' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
  });

  it('is 503 and hides the error when the query fails', async () => {
    const broken = {
      select: () => {
        throw new Error('connect ECONNREFUSED 10.0.0.1');
      },
    } as unknown as Db;
    const app = await build({ db: broken, env: signedIn });
    const res = await app.inject({ url: '/api/leaderboard' });
    expect(res.statusCode).toBe(503);
    expect(res.body).not.toContain('10.0.0.1');
  });
});

describe('without DATABASE_URL', () => {
  it('health is fine off production', async () => {
    const app = await build();
    expect((await app.inject({ url: '/health' })).statusCode).toBe(200);
  });

  it('health fails in production', async () => {
    const app = await build({ env: { NODE_ENV: 'production' } });
    const res = await app.inject({ url: '/health' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ ok: false });
  });

  it('the migrate step skips off production', async () => {
    await expect(runMigrations({})).resolves.toBeUndefined();
  });

  it('the migrate step fails in production', async () => {
    await expect(runMigrations({ NODE_ENV: 'production' })).rejects.toThrow('DATABASE_URL');
  });
});

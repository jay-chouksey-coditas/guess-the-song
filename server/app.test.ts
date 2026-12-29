import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';

const ok = async () => {};

describe('health', () => {
  it('health answers without login', async () => {
    let pings = 0;
    const app = await buildApp({
      pingDb: async () => {
        pings += 1;
      },
    });
    const res = await app.inject({ url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(pings).toBe(1);
    await app.close();
  });

  it('health is 503 and hides the error when the database is down', async () => {
    const app = await buildApp({
      pingDb: async () => {
        throw new Error('connect ECONNREFUSED 10.0.0.1');
      },
    });
    const res = await app.inject({ url: '/health' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ ok: false });
    await app.close();
  });
});

describe('web app', () => {
  let webDir: string;

  beforeAll(async () => {
    webDir = await mkdtemp(join(tmpdir(), 'guess-web-'));
    await writeFile(join(webDir, 'index.html'), '<title>Guess the Song</title>');
    await writeFile(join(webDir, 'app.js'), 'console.log(1)');
  });

  afterAll(async () => {
    await rm(webDir, { recursive: true, force: true });
  });

  it.each(['/', '/room/ABC123', '/apixyz'])('serves index.html for %s', async (url) => {
    const app = await buildApp({ pingDb: ok, webDir });
    const res = await app.inject({ url });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('Guess the Song');
    await app.close();
  });

  it('serves built files', async () => {
    const app = await buildApp({ pingDb: ok, webDir });
    const res = await app.inject({ url: '/app.js' });
    expect(res.body).toBe('console.log(1)');
    await app.close();
  });

  it.each([
    ['GET', '/api'],
    ['GET', '/api/nope?x=1'],
    ['POST', '/room'],
  ] as const)('%s %s is a 404, not the web app', async (method, url) => {
    const app = await buildApp({ pingDb: ok, webDir });
    const res = await app.inject({ method, url });
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain('Guess the Song');
    await app.close();
  });

  it('starts without a built web app', async () => {
    const app = await buildApp({ pingDb: ok, webDir: join(webDir, 'missing') });
    expect((await app.inject({ url: '/' })).statusCode).toBe(404);
    await app.close();
  });
});

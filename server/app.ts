import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import pg from 'pg';
import { loadConfig } from './config.js';

export type AppDeps = {
  /** Rejects when the database is unreachable. */
  pingDb?: () => Promise<void>;
  /** Folder holding the built web app. */
  webDir?: string;
  logger?: boolean;
};

export async function buildApp(deps: AppDeps = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.logger ?? false });
  const pingDb = deps.pingDb ?? databasePing(app, loadConfig(process.env).databaseUrl);

  app.get('/health', async (request, reply) => {
    try {
      await pingDb();
      return { ok: true };
    } catch (error) {
      request.log.error(error, 'database ping failed');
      return reply.code(503).send({ ok: false });
    }
  });

  // The release folder is the working directory, both locally and on the lab.
  const webDir = resolve(deps.webDir ?? 'dist/web');
  if (existsSync(join(webDir, 'index.html'))) {
    await app.register(fastifyStatic, { root: webDir });
    app.setNotFoundHandler((request, reply) => {
      const path = request.url.split('?')[0] ?? '';
      const isApi = path === '/api' || path.startsWith('/api/');
      if (request.method !== 'GET' || isApi) {
        return reply.code(404).send({ error: 'Not found' });
      }
      return reply.sendFile('index.html');
    });
  }

  return app;
}

/** Without a database URL there is nothing to check, so the ping succeeds. */
function databasePing(app: FastifyInstance, url: string | undefined): () => Promise<void> {
  if (!url) return async () => {};
  const pool = new pg.Pool({
    connectionString: url,
    max: 1,
    connectionTimeoutMillis: 3000,
    query_timeout: 3000,
  });
  // An idle connection dropped by Postgres must not crash the process.
  pool.on('error', (error) => app.log.error(error, 'database connection lost'));
  app.addHook('onClose', () => pool.end());
  return async () => {
    await pool.query('select 1');
  };
}

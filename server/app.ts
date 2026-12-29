import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import pg from 'pg';
import { type AuthOptions, registerAuth } from './auth.js';
import { loadConfig } from './config.js';
import { registerSongRoutes } from './routes/songs.js';

export type AppDeps = {
  /** Rejects when the database is unreachable. */
  pingDb?: () => Promise<void>;
  /** Folder holding the built web app. */
  webDir?: string;
  /** A stream receives the log lines instead of stdout. */
  logger?: boolean | { stream: { write: (line: string) => void } };
  /** Settings; process.env unless a test replaces them. */
  env?: NodeJS.ProcessEnv;
  discoverOidc?: AuthOptions['discoverOidc'];
};

export async function buildApp(deps: AppDeps = {}): Promise<FastifyInstance> {
  const env = deps.env ?? process.env;
  const app = Fastify({ logger: loggerOptions(deps.logger) });
  const pingDb = deps.pingDb ?? databasePing(app, loadConfig(env).databaseUrl);

  await registerAuth(app, { env, discoverOidc: deps.discoverOidc });
  registerSongRoutes(app);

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
  const hasWebApp = existsSync(join(webDir, 'index.html'));
  if (hasWebApp) {
    await app.register(fastifyStatic, { root: webDir });
  }

  // Set even without a web app: Fastify's default handler logs the full URL.
  app.setNotFoundHandler((request, reply) => {
    const path = withoutQuery(request.url);
    const isApi = path === '/api' || path.startsWith('/api/');
    if (!hasWebApp || request.method !== 'GET' || isApi) {
      return reply.code(404).send({ error: 'Not found' });
    }
    return reply.sendFile('index.html');
  });

  return app;
}

const withoutQuery = (url: string) => url.split('?')[0] ?? '';

/** Query strings stay out of the log: the sign-in callback carries the OAuth code. */
function loggerOptions(logger: AppDeps['logger']) {
  if (!logger) return false;
  return {
    ...(logger === true ? {} : logger),
    serializers: {
      req: (request: FastifyRequest) => ({
        method: request.method,
        url: withoutQuery(request.url),
        host: request.host,
        remoteAddress: request.ip,
      }),
    },
  };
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

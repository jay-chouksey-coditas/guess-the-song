import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { type AuthOptions, registerAuth } from './auth.js';
import { loadConfig } from './config.js';
import { createDb, createPool, type Db, databaseRequired } from './db/client.js';
import { saveRound } from './db/results.js';
import { createRooms } from './game/rooms.js';
import { registerLeaderboardRoutes } from './routes/leaderboard.js';
import { registerSongRoutes } from './routes/songs.js';
import { registerRoomRoutes } from './routes/ws.js';
import { loadCatalog } from './songs/catalog.js';
import { createPreviewLookup, type PreviewLookup } from './songs/preview.js';

export type AppDeps = {
  /** Replaces the database built from DATABASE_URL. */
  db?: Db;
  /** Rejects when the database is unreachable. */
  pingDb?: () => Promise<void>;
  /** Folder holding the built web app. */
  webDir?: string;
  /** A stream receives the log lines instead of stdout. */
  logger?: boolean | { stream: { write: (line: string) => void } };
  /** Settings; process.env unless a test replaces them. */
  env?: NodeJS.ProcessEnv;
  discoverOidc?: AuthOptions['discoverOidc'];
  /** Replaces the lookup at Apple. */
  previews?: PreviewLookup;
};

export async function buildApp(deps: AppDeps = {}): Promise<FastifyInstance> {
  const env = deps.env ?? process.env;
  const app = Fastify({ logger: loggerOptions(deps.logger) });
  const database = connectDatabase(app, env);
  // Undefined without DATABASE_URL: nothing is saved and the leaderboard is empty.
  const db = deps.db ?? database.db;
  const pingDb = deps.pingDb ?? database.ping;

  await registerAuth(app, { env, discoverOidc: deps.discoverOidc });
  registerSongRoutes(app);
  registerLeaderboardRoutes(app, db);
  const rooms = createRooms({
    catalog: loadCatalog(),
    previews: deps.previews ?? createPreviewLookup(),
    saveRound: (result) => saveRound(db, result),
    log: app.log,
  });
  app.addHook('onClose', async () => rooms.close());
  await registerRoomRoutes(app, rooms, env);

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
    // A file a newer build no longer has must not come back as the page.
    const isAsset = path.startsWith('/assets/');
    if (!hasWebApp || request.method !== 'GET' || isApi || isAsset) {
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

/**
 * Without a database URL there is nothing to check, so the ping succeeds,
 * except in production, where it fails so that such a release is not accepted.
 */
function connectDatabase(app: FastifyInstance, env: NodeJS.ProcessEnv) {
  const url = loadConfig(env).databaseUrl;
  if (!url) {
    const ping = async () => {
      if (databaseRequired(env)) throw new Error('DATABASE_URL is not set');
    };
    return { db: undefined, ping };
  }
  const pool = createPool(url, (error) => app.log.error(error, 'database connection lost'));
  app.addHook('onClose', () => pool.end());
  const ping = async () => {
    await pool.query('select 1');
  };
  return { db: createDb(pool), ping };
}

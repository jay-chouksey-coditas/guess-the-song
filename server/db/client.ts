import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { loadConfig } from '../config.js';

/** Any Drizzle Postgres database: node-postgres in the app, PGlite in the tests. */
export type Db = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;

export function createPool(url: string, onError: (error: Error) => void): pg.Pool {
  const pool = new pg.Pool({
    connectionString: url,
    max: 5,
    connectionTimeoutMillis: 3000,
    query_timeout: 5000,
  });
  // An idle connection dropped by Postgres must not crash the process.
  pool.on('error', onError);
  return pool;
}

export const createDb = (pool: pg.Pool): Db => drizzle(pool);

/** A deployed app without a database would silently lose every score. */
export function databaseRequired(env: NodeJS.ProcessEnv): boolean {
  return env.NODE_ENV === 'production';
}

/** The release step: applies the migrations in `drizzle/`. */
export async function runMigrations(env: NodeJS.ProcessEnv): Promise<void> {
  const { databaseUrl } = loadConfig(env);
  if (!databaseUrl) {
    if (databaseRequired(env)) throw new Error('DATABASE_URL is not set');
    console.log('DATABASE_URL is not set: no migrations to run.');
    return;
  }
  // No query timeout: a migration may take longer than a request is allowed to.
  const pool = new pg.Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 10_000 });
  try {
    // The release folder is the working directory, both locally and on the lab.
    await migrate(drizzle(pool), { migrationsFolder: resolve('drizzle') });
    console.log('Migrations applied.');
  } finally {
    await pool.end();
  }
}

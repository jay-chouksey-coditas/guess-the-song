import { defineConfig } from 'drizzle-kit';

// Only for `pnpm db:generate`, which needs no database.
export default defineConfig({
  dialect: 'postgresql',
  schema: './server/db/schema.ts',
  out: './drizzle',
});

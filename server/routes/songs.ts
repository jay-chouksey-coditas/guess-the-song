import type { FastifyInstance } from 'fastify';
import { requireUser } from '../auth.js';
import { loadCatalog } from '../songs/catalog.js';

export function registerSongRoutes(app: FastifyInstance) {
  // Titles only, for the guess box. Sorted, so the order says nothing about the file.
  const titles = loadCatalog()
    .map((song) => song.title)
    .sort((a, b) => a.localeCompare(b));
  app.get('/api/songs/titles', { preHandler: requireUser }, async () => titles);
}

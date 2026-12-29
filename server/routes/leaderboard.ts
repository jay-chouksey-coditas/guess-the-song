import type { FastifyInstance } from 'fastify';
import { requireUser } from '../auth.js';
import type { Db } from '../db/client.js';
import { allTimeBoard } from '../db/results.js';

export function registerLeaderboardRoutes(app: FastifyInstance, db: Db | undefined) {
  app.get('/api/leaderboard', { preHandler: requireUser }, async (request, reply) => {
    try {
      return await allTimeBoard(db, 50);
    } catch (error) {
      request.log.error(error, 'leaderboard query failed');
      return reply.code(503).send({ error: 'The leaderboard is unavailable. Try again.' });
    }
  });
}

import { integer, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';

/** One row per player per round. The key makes saving a round again a no-op. */
export const roundScores = pgTable(
  'round_scores',
  {
    gameId: text('game_id').notNull(),
    round: integer('round').notNull(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    points: integer('points').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.gameId, table.round, table.email] })],
);

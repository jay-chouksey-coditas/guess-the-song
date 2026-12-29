import { asc, count, desc, max, sql, sum } from 'drizzle-orm';
import type { RoundResult } from '../game/engine.js';
import type { Db } from './client.js';
import { roundScores } from './schema.js';

export type BoardRow = { name: string; total: number; games: number; best: number };

/** Saving the same round again changes nothing. Without a database, does nothing. */
export async function saveRound(db: Db | undefined, result: RoundResult): Promise<void> {
  const { gameId, round, scores } = result;
  if (!db || scores.length === 0) return;
  await db
    .insert(roundScores)
    .values(scores.map((score) => ({ gameId, round, ...score })))
    .onConflictDoNothing();
}

/** Highest total first. Empty without a database. */
export async function allTimeBoard(db: Db | undefined, limit: number): Promise<BoardRow[]> {
  if (!db) return [];
  const games = db
    .select({
      email: roundScores.email,
      name: sql<string>`(array_agg(${roundScores.name} order by ${roundScores.createdAt} desc))[1]`.as(
        'game_name',
      ),
      points: sum(roundScores.points).as('game_points'),
      playedAt: max(roundScores.createdAt).as('played_at'),
    })
    .from(roundScores)
    .groupBy(roundScores.gameId, roundScores.email)
    .as('games');

  // The email groups the rows and is never selected: it must not leave the server.
  const name = sql<string>`(array_agg(${games.name} order by ${games.playedAt} desc))[1]`;
  const total = sql<number>`sum(${games.points})`.mapWith(Number);
  return db
    .select({
      name,
      total,
      games: count(),
      best: sql<number>`max(${games.points})`.mapWith(Number),
    })
    .from(games)
    .groupBy(games.email)
    .orderBy(desc(total), asc(name), asc(games.email))
    .limit(limit);
}

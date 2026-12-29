/**
 * The rules of a room, as a pure state machine: no timers, no network, no
 * database. The only clock is the `now` passed in, in milliseconds.
 */
import type { User } from '../auth.js';
import type { Song } from '../songs/catalog.js';
import { isCorrectGuess } from '../songs/match.js';
import type { Phase, PlayerView, ServerMessage, Standing } from './protocol.js';

export type { Phase, PlayerView };

const COUNTDOWN_MS = 3000;
const CLIP_MS = 30_000;
const GUESS_GAP_MS = 1000;
const HOST_GRACE_MS = 30_000;
const MAX_PLAYERS = 100;
const ROUND_CHOICES = [5, 10, 15];

export type RoundSong = Song & { previewUrl: string };

export type Player = {
  email: string;
  name: string;
  score: number;
  connected: boolean;
  /** Null while connected. */
  disconnectedAt: number | null;
  /** The first round this player may score in. */
  eligibleFrom: number;
  /** Points won in the current round, or null if not answered. */
  roundPoints: number | null;
  lastGuessAt: number | null;
};

export type GameState = {
  code: string;
  gameId: string;
  hostEmail: string;
  phase: Phase;
  /** By email, in order of joining. */
  players: Map<string, Player>;
  /** One per round; empty until the start. */
  songs: RoundSong[];
  /** 1 for the first round, 0 in the lobby. */
  round: number;
  startsAt: number | null;
  endsAt: number | null;
};

export type GameEvent =
  /** Also a reconnect, or another tab. */
  | { type: 'join'; user: User }
  /** The player's last connection closed. */
  | { type: 'leave'; email: string }
  /** `songs` holds one song per round, previews already looked up. */
  | { type: 'start'; email: string; rounds: number; songs: RoundSong[] }
  | { type: 'guess'; email: string; text: string }
  | { type: 'next'; email: string }
  /** A new game in the same room, under an id of its own so that it is saved. */
  | { type: 'again'; email: string; gameId: string }
  | { type: 'tick' };

export type RoundResult = {
  gameId: string;
  round: number;
  scores: { email: string; name: string; points: number }[];
};

export type Effect =
  /** Send every player their new view. */
  | { type: 'broadcast' }
  | { type: 'tell'; email: string; message: ServerMessage }
  | { type: 'roundFinished'; result: RoundResult };

function newPlayer(user: User, eligibleFrom: number, disconnectedAt: number | null): Player {
  return {
    email: user.email,
    name: user.name,
    score: 0,
    connected: disconnectedAt === null,
    disconnectedAt,
    eligibleFrom,
    roundPoints: null,
    lastGuessAt: null,
  };
}

/** The host is in the room from the start, but counts as away until they join. */
export function createGame(code: string, gameId: string, host: User, now: number): GameState {
  return {
    code,
    gameId,
    hostEmail: host.email,
    phase: 'lobby',
    players: new Map([[host.email, newPlayer(host, 1, now)]]),
    songs: [],
    round: 0,
    startsAt: null,
    endsAt: null,
  };
}

/** 1000 at once, falling evenly to 500 at the end of the clip, then nothing. */
export function scoreFor(elapsedMs: number): number {
  if (elapsedMs > CLIP_MS) return 0;
  return Math.round(1000 - (500 * Math.max(elapsedMs, 0)) / CLIP_MS);
}

/** One event's worth of changes. `state` is a private copy that may be written to. */
type Turn = { state: GameState; effects: Effect[]; changed: boolean };

function update(turn: Turn, player: Player, changes: Partial<Player>) {
  turn.state.players.set(player.email, { ...player, ...changes });
}

function startRound(turn: Turn, round: number, now: number) {
  const { state } = turn;
  state.phase = 'countdown';
  state.round = round;
  state.startsAt = now + COUNTDOWN_MS;
  state.endsAt = state.startsAt + CLIP_MS;
  for (const player of state.players.values()) update(turn, player, { roundPoints: null });
  turn.changed = true;
}

function endRound(turn: Turn) {
  const { state } = turn;
  state.phase = 'reveal';
  turn.changed = true;
  // Those who took part: there to the end, or gone after scoring.
  const scores = [...state.players.values()]
    .filter((p) => p.eligibleFrom <= state.round && (p.connected || p.roundPoints !== null))
    .map(({ email, name, roundPoints }) => ({ email, name, points: roundPoints ?? 0 }));
  if (scores.length === 0) return;
  turn.effects.push({
    type: 'roundFinished',
    result: { gameId: state.gameId, round: state.round, scores },
  });
}

/** With nobody connected the round runs on, so a dropped connection costs nothing. */
function allAnswered(state: GameState): boolean {
  const waited = [...state.players.values()].filter(
    (p) => p.connected && p.eligibleFrom <= state.round,
  );
  return waited.length > 0 && waited.every((p) => p.roundPoints !== null);
}

function handOverHost(turn: Turn, now: number) {
  const { state } = turn;
  const since = state.players.get(state.hostEmail)?.disconnectedAt;
  if (since === null || since === undefined || now - since < HOST_GRACE_MS) return;
  const heir = [...state.players.values()].find((p) => p.connected);
  if (!heir) return;
  state.hostEmail = heir.email;
  turn.changed = true;
}

/** What follows from the time alone, or from who is still here. */
function settle(turn: Turn, now: number, roundOver: boolean) {
  const { state } = turn;
  if (state.phase === 'countdown' && state.startsAt !== null && now >= state.startsAt) {
    state.phase = 'playing';
    turn.changed = true;
  }
  if (state.phase === 'playing' && (roundOver || allAnswered(state))) endRound(turn);
  handOverHost(turn, now);
}

function handle(turn: Turn, event: GameEvent, now: number, catalog: Song[]) {
  const { state } = turn;
  switch (event.type) {
    case 'join': {
      const { email, name } = event.user;
      const player = state.players.get(email);
      if (player) {
        update(turn, player, { name, connected: true, disconnectedAt: null });
      } else {
        if (state.players.size >= MAX_PLAYERS) return;
        state.players.set(email, newPlayer(event.user, state.round + 1, null));
      }
      turn.changed = true;
      return;
    }
    case 'leave': {
      const player = state.players.get(event.email);
      if (!player?.connected) return;
      update(turn, player, { connected: false, disconnectedAt: now });
      turn.changed = true;
      return;
    }
    case 'start': {
      const { email, rounds, songs } = event;
      if (email !== state.hostEmail || state.phase !== 'lobby') return;
      if (!ROUND_CHOICES.includes(rounds) || songs.length !== rounds) return;
      state.songs = songs;
      startRound(turn, 1, now);
      return;
    }
    case 'guess': {
      const player = state.players.get(event.email);
      const song = state.songs[state.round - 1];
      if (state.phase !== 'playing' || state.startsAt === null || !song || !player) return;
      if (player.eligibleFrom > state.round || player.roundPoints !== null) return;
      if (player.lastGuessAt !== null && now - player.lastGuessAt < GUESS_GAP_MS) {
        // Not judged, but answered: silence would leave the last verdict standing.
        turn.effects.push({
          type: 'tell',
          email: player.email,
          message: { type: 'guessResult', correct: false, points: 0, ignored: true },
        });
        return;
      }
      const correct = isCorrectGuess(event.text, song, catalog);
      const points = correct ? scoreFor(now - state.startsAt) : 0;
      update(turn, player, {
        lastGuessAt: now,
        ...(correct && { score: player.score + points, roundPoints: points }),
      });
      turn.effects.push({
        type: 'tell',
        email: player.email,
        message: { type: 'guessResult', correct, points },
      });
      if (correct) turn.changed = true;
      return;
    }
    case 'next': {
      if (event.email !== state.hostEmail || state.phase !== 'reveal') return;
      if (state.round < state.songs.length) {
        startRound(turn, state.round + 1, now);
      } else {
        state.phase = 'podium';
        state.startsAt = null;
        state.endsAt = null;
        turn.changed = true;
      }
      return;
    }
    case 'again': {
      if (event.email !== state.hostEmail || state.phase !== 'podium') return;
      state.gameId = event.gameId;
      state.phase = 'lobby';
      state.round = 0;
      state.songs = [];
      for (const player of state.players.values()) {
        update(turn, player, { score: 0, eligibleFrom: 1, roundPoints: null, lastGuessAt: null });
      }
      turn.changed = true;
      return;
    }
    case 'tick':
      return;
  }
}

export function reduce(
  state: GameState,
  event: GameEvent,
  now: number,
  catalog: Song[],
): { state: GameState; effects: Effect[] } {
  const turn: Turn = {
    state: { ...state, players: new Map(state.players) },
    effects: [],
    changed: false,
  };
  const { endsAt } = state;
  // First bring the room up to date. A guess on the deadline itself still counts.
  settle(turn, now, endsAt !== null && now > endsAt);
  handle(turn, event, now, catalog);
  const current = turn.state.endsAt;
  settle(turn, now, current !== null && now >= current);
  if (turn.changed) turn.effects.push({ type: 'broadcast' });
  return { state: turn.state, effects: turn.effects };
}

function standings(players: (Player & { id: number })[]): Standing[] {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  return sorted.map(({ id, name, score }) => ({
    id,
    rank: sorted.findIndex((p) => p.score === score) + 1,
    name,
    score,
  }));
}

/** What one player may see. Nothing names the song before the reveal. */
export function viewFor(state: GameState, email: string): PlayerView {
  const { phase, round } = state;
  const players = [...state.players.values()].map((player, id) => ({ ...player, id }));
  const you = players.find((p) => p.email === email);
  const clipOn = phase === 'countdown' || phase === 'playing';
  const inRound = clipOn || phase === 'reveal';
  const song = state.songs[round - 1];

  return {
    code: state.code,
    phase,
    youAreHost: email === state.hostEmail,
    you: you
      ? {
          id: you.id,
          score: you.score,
          eligible: inRound && you.eligibleFrom <= round,
          points: inRound ? you.roundPoints : null,
        }
      : null,
    players: players.map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      connected: p.connected,
      gotIt: inRound && p.roundPoints !== null,
      isHost: p.email === state.hostEmail,
    })),
    round,
    totalRounds: state.songs.length,
    startsAt: state.startsAt,
    endsAt: state.endsAt,
    previewUrl: clipOn && song ? song.previewUrl : null,
    reveal:
      phase === 'reveal' && song
        ? {
            title: song.title,
            film: song.film,
            youtubeId: song.youtubeId,
            previewUrl: song.previewUrl,
            appleTrackId: song.appleTrackId,
            scores: players
              .filter((p) => p.eligibleFrom <= round)
              .map(({ id, name, roundPoints }) => ({ id, name, points: roundPoints ?? 0 }))
              .sort((a, b) => b.points - a.points),
          }
        : null,
    standings: phase === 'reveal' || phase === 'podium' ? standings(players) : null,
  };
}

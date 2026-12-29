import { describe, expect, it } from 'vitest';
import type { User } from '../auth.js';
import type { Song } from '../songs/catalog.js';
import {
  createGame,
  type Effect,
  type GameEvent,
  type GameState,
  type RoundSong,
  reduce,
  scoreFor,
  viewFor,
} from './engine.js';

const user = (id: string): User => ({ email: `${id}@coditas.com`, name: id.toUpperCase() });
const host = user('host');
const asha = user('asha');
const ravi = user('ravi');

const song = (n: number): RoundSong => ({
  id: `id-${n}`,
  title: `Secret Title ${'abcdefghijklmnopqrst'[n]}`,
  aliases: [],
  film: `Hidden Film ${n}`,
  year: 2000,
  appleTrackId: 900000 + n,
  youtubeId: n === 1 ? '' : `ytSecret${n}`,
  previewUrl: `https://audio.example/clip${n}.m4a`,
});
const songs = (count: number) => Array.from({ length: count }, (_, n) => song(n));
const catalog: Song[] = songs(15);
const answer = (round: number) => song(round - 1).title;

const T0 = 1_000_000;
/** When round 1 starts playing, if the host started at T0. */
const PLAY = T0 + 3000;

type Step = { state: GameState; effects: Effect[] };
const run = (state: GameState, event: GameEvent, now: number): Step =>
  reduce(state, event, now, catalog);

const apply = (state: GameState, now: number, ...events: GameEvent[]) =>
  events.reduce((current, event) => run(current, event, now).state, state);

const join = (who: User): GameEvent => ({ type: 'join', user: who });
const leave = (who: User): GameEvent => ({ type: 'leave', email: who.email });
const next = (who: User): GameEvent => ({ type: 'next', email: who.email });
const tick: GameEvent = { type: 'tick' };
const start = (who: User, rounds = 5): GameEvent => ({
  type: 'start',
  email: who.email,
  rounds,
  songs: songs(rounds),
});
const guess = (who: User, text: string): GameEvent => ({ type: 'guess', email: who.email, text });

const lobby = (...others: User[]) =>
  apply(createGame('ABC234', 'game-1', host, T0), T0, join(host), ...others.map(join));
const playing = (...others: User[]) => apply(lobby(...others), T0, start(host));
const revealed = (...others: User[]) => apply(playing(...others), PLAY + 30000, tick);

const player = (state: GameState, who: User) => {
  const found = state.players.get(who.email);
  if (!found) throw new Error(`no player ${who.email}`);
  return found;
};
const finished = (effects: Effect[]) => effects.filter((e) => e.type === 'roundFinished');

describe('scoreFor', () => {
  it('falls evenly from 1000 to 500, then nothing', () => {
    expect(scoreFor(0)).toBe(1000);
    expect(scoreFor(15000)).toBe(750);
    expect(scoreFor(30000)).toBe(500);
    expect(scoreFor(30001)).toBe(0);
    expect(scoreFor(-5)).toBe(1000);
  });
});

describe('lobby and start', () => {
  it('creates a room in the lobby with the host as a player', () => {
    const state = createGame('ABC234', 'game-1', host, T0);
    expect(state).toMatchObject({ phase: 'lobby', round: 0, hostEmail: host.email });
    expect([...state.players.keys()]).toEqual([host.email]);
  });

  it('gives a 3 s countdown, then 30 s of play', () => {
    const state = playing();
    expect(state).toMatchObject({ phase: 'countdown', round: 1 });
    expect(state.startsAt).toBe(PLAY);
    expect(state.endsAt).toBe(PLAY + 30000);
    expect(apply(state, PLAY - 1, tick).phase).toBe('countdown');
    expect(apply(state, PLAY, tick).phase).toBe('playing');
  });

  it('ignores a start from someone who is not the host', () => {
    const state = lobby(asha);
    const step = run(state, start(asha), T0);
    expect(step.state.phase).toBe('lobby');
    expect(step.effects).toEqual([]);
  });

  it('makes one transition for a repeated start', () => {
    const state = playing();
    const step = run(state, start(host), T0 + 1000);
    expect(step.state.startsAt).toBe(state.startsAt);
    expect(step.effects).toEqual([]);
  });

  it.each([0, 1, 7, 20])('ignores a start with %i rounds', (rounds) => {
    expect(apply(lobby(), T0, start(host, rounds)).phase).toBe('lobby');
  });

  it('ignores a start whose songs do not match the rounds', () => {
    const event: GameEvent = { type: 'start', email: host.email, rounds: 10, songs: songs(5) };
    expect(apply(lobby(), T0, event).phase).toBe('lobby');
  });

  it.each([5, 10, 15])('accepts %i rounds', (rounds) => {
    expect(apply(lobby(), T0, start(host, rounds)).songs).toHaveLength(rounds);
  });
});

describe('guessing', () => {
  it('scores a correct guess by the time taken and tells only that player', () => {
    const step = run(playing(asha), guess(asha, answer(1)), PLAY + 15000);
    expect(player(step.state, asha).score).toBe(750);
    expect(step.effects).toEqual([
      {
        type: 'tell',
        email: asha.email,
        message: { type: 'guessResult', correct: true, points: 750 },
      },
      { type: 'broadcast' },
    ]);
  });

  it('tells the player of a wrong guess and lets them retry after a second', () => {
    const on = apply(playing(asha), PLAY, tick);
    const wrong = run(on, guess(asha, 'no idea'), PLAY);
    expect(wrong.effects).toEqual([
      {
        type: 'tell',
        email: asha.email,
        message: { type: 'guessResult', correct: false, points: 0 },
      },
    ]);
    const retry = apply(wrong.state, PLAY + 1000, guess(asha, answer(1)));
    expect(player(retry, asha).score).toBeGreaterThan(0);
  });

  it('answers a second guess within 1000 ms as ignored, and does not judge it', () => {
    const wrong = apply(playing(asha), PLAY, guess(asha, 'no idea'));
    const step = run(wrong, guess(asha, answer(1)), PLAY + 999);
    expect(player(step.state, asha).score).toBe(0);
    expect(step.effects).toEqual([
      {
        type: 'tell',
        email: asha.email,
        message: { type: 'guessResult', correct: false, points: 0, ignored: true },
      },
    ]);
    // The ignored guess does not push the next allowed one further away.
    expect(player(apply(step.state, PLAY + 1000, guess(asha, answer(1))), asha).score).not.toBe(0);
  });

  it('adds nothing for a second correct guess', () => {
    const once = apply(playing(asha), PLAY, guess(asha, answer(1)));
    const step = run(once, guess(asha, answer(1)), PLAY + 5000);
    expect(player(step.state, asha).score).toBe(1000);
    expect(step.effects).toEqual([]);
  });

  it('scores a guess at the deadline 500 and one after it nothing', () => {
    expect(player(apply(playing(asha), PLAY + 30000, guess(asha, answer(1))), asha).score).toBe(
      500,
    );

    const late = run(playing(asha), guess(asha, answer(1)), PLAY + 30001);
    expect(player(late.state, asha).score).toBe(0);
    expect(late.state.phase).toBe('reveal');
    expect(late.effects.filter((e) => e.type === 'tell')).toEqual([]);
  });

  it('ignores guesses before the clip starts, and from strangers', () => {
    expect(player(apply(playing(asha), PLAY - 1, guess(asha, answer(1))), asha).score).toBe(0);
    const step = run(playing(asha), guess(ravi, answer(1)), PLAY);
    expect(step.state.players.has(ravi.email)).toBe(false);
    expect(step.effects.filter((e) => e.type === 'tell')).toEqual([]);
  });
});

describe('joining and leaving', () => {
  it('keeps score and player count on rejoin, with no second chance to score', () => {
    const scored = apply(playing(asha), PLAY, guess(asha, answer(1)));
    const back = apply(scored, PLAY + 2000, leave(asha), join(asha));
    expect(back.players.size).toBe(2);
    expect(player(back, asha)).toMatchObject({ score: 1000, connected: true });
    // A second tab is one more join of the same player.
    const again = apply(back, PLAY + 4000, join(asha), guess(asha, answer(1)));
    expect(again.players.size).toBe(2);
    expect(player(again, asha).score).toBe(1000);
  });

  it('keeps the guess limit across a rejoin', () => {
    const wrong = apply(playing(asha), PLAY, guess(asha, 'no idea'));
    const back = apply(wrong, PLAY + 500, leave(asha), join(asha), guess(asha, answer(1)));
    expect(player(back, asha).score).toBe(0);
  });

  it.each([
    ['countdown', T0 + 1000],
    ['play', PLAY + 1000],
  ])('lets a player joining during the %s score only from the next round', (_, now) => {
    const joined = apply(playing(asha), now, join(ravi));
    const tried = apply(joined, PLAY + 2000, guess(ravi, answer(1)));
    expect(player(tried, ravi).score).toBe(0);

    const round2 = apply(tried, PLAY + 30000, tick, next(host));
    const scored = apply(round2, PLAY + 33000, guess(ravi, answer(2)));
    expect(player(scored, ravi).score).toBe(1000);
  });

  it('refuses the 101st player, but lets the 100 rejoin', () => {
    const others = Array.from({ length: 99 }, (_, i) => user(`p${i}`));
    const full = lobby(...others);
    expect(full.players.size).toBe(100);
    const step = run(full, join(user('late')), T0);
    expect(step.state.players.size).toBe(100);
    expect(step.effects).toEqual([]);
    const back = apply(full, T0, leave(asha), leave(others[0] as User), join(others[0] as User));
    expect(player(back, others[0] as User).connected).toBe(true);
  });
});

describe('ending a round', () => {
  it('ends when all connected eligible players have answered', () => {
    const one = apply(playing(asha), PLAY, guess(host, answer(1)));
    expect(one.phase).toBe('playing');
    const step = run(one, guess(asha, answer(1)), PLAY + 3000);
    expect(step.state.phase).toBe('reveal');
    expect(finished(step.effects)).toEqual([
      {
        type: 'roundFinished',
        result: {
          gameId: 'game-1',
          round: 1,
          scores: [
            { email: host.email, name: 'HOST', points: 1000 },
            { email: asha.email, name: 'ASHA', points: 950 },
          ],
        },
      },
    ]);
  });

  it('does not wait for players who left or who joined mid-round', () => {
    const state = apply(playing(asha, ravi), PLAY, join(user('new')), leave(ravi));
    const done = apply(state, PLAY + 1000, guess(host, answer(1)), guess(asha, answer(1)));
    expect(done.phase).toBe('reveal');
  });

  it('ends when the last player without an answer leaves', () => {
    const state = apply(playing(asha), PLAY, guess(host, answer(1)));
    expect(apply(state, PLAY + 1000, leave(asha)).phase).toBe('reveal');
  });

  it('keeps playing while everyone is briefly gone', () => {
    const state = apply(playing(), PLAY, leave(host));
    expect(state.phase).toBe('playing');
    expect(apply(state, PLAY + 1000, join(host)).phase).toBe('playing');
  });

  it('ends at endsAt, once', () => {
    const state = playing(asha);
    expect(apply(state, PLAY + 29999, tick).phase).toBe('playing');
    const step = run(state, tick, PLAY + 30000);
    expect(step.state.phase).toBe('reveal');
    expect(finished(step.effects)).toHaveLength(1);
    expect(step.effects).toContainEqual({ type: 'broadcast' });
    expect(run(step.state, tick, PLAY + 31000).effects).toEqual([]);
  });

  it('records a player who scored and then left', () => {
    const state = apply(
      playing(asha, ravi),
      PLAY,
      guess(asha, answer(1)),
      leave(asha),
      leave(ravi),
    );
    const step = run(state, tick, PLAY + 30000);
    const [effect] = finished(step.effects);
    expect(effect?.type === 'roundFinished' && effect.result.scores).toEqual([
      { email: host.email, name: 'HOST', points: 0 },
      { email: asha.email, name: 'ASHA', points: 1000 },
    ]);
  });
});

describe('next and podium', () => {
  it('ignores next from a non-host, and outside the reveal', () => {
    expect(apply(revealed(asha), PLAY + 31000, next(asha)).phase).toBe('reveal');
    expect(apply(playing(), PLAY + 1000, next(host)).phase).toBe('playing');
    expect(apply(lobby(), T0, next(host)).phase).toBe('lobby');
  });

  it('makes one transition for a repeated next', () => {
    const once = apply(revealed(), PLAY + 31000, next(host));
    expect(once).toMatchObject({ phase: 'countdown', round: 2 });
    expect(once.startsAt).toBe(PLAY + 34000);
    const step = run(once, next(host), PLAY + 31100);
    expect(step.state.round).toBe(2);
    expect(step.effects).toEqual([]);
  });

  it('gives the podium after the last reveal', () => {
    let state = playing(asha);
    let now = T0;
    for (let round = 1; round <= 5; round++) {
      state = apply(state, now + 3000, guess(asha, answer(round)));
      now += 33000;
      state = apply(state, now, tick);
      expect(state).toMatchObject({ phase: 'reveal', round });
      state = apply(state, now, next(host));
    }
    expect(state.phase).toBe('podium');
    expect(player(state, asha).score).toBe(5000);
    expect(apply(state, now + 1000, next(host), start(host)).phase).toBe('podium');
  });
});

describe('play again', () => {
  const again = (who: User, gameId = 'game-2'): GameEvent => ({
    type: 'again',
    email: who.email,
    gameId,
  });
  /** Five rounds, Asha right each time. Ravi joins during the last. */
  function atPodium() {
    let state = playing(asha);
    let now = T0;
    for (let round = 1; round <= 5; round++) {
      state = apply(state, now + 3000, guess(asha, answer(round)));
      now += 33000;
      state = apply(state, now, tick);
      if (round === 5) state = apply(state, now, join(ravi));
      state = apply(state, now, next(host));
    }
    return { state, now };
  }

  it('takes the same room back to the lobby as a new game', () => {
    const { state, now } = atPodium();
    const step = run(state, again(host), now + 1000);
    expect(step.state).toMatchObject({
      code: 'ABC234',
      gameId: 'game-2',
      hostEmail: host.email,
      phase: 'lobby',
      round: 0,
      songs: [],
      startsAt: null,
      endsAt: null,
    });
    expect([...step.state.players.keys()]).toEqual([host.email, asha.email, ravi.email]);
    for (const who of [host, asha, ravi]) {
      expect(player(step.state, who)).toMatchObject({
        score: 0,
        eligibleFrom: 1,
        roundPoints: null,
        lastGuessAt: null,
        connected: true,
      });
    }
    expect(step.effects).toEqual([{ type: 'broadcast' }]);
  });

  it('lets everyone, late joiners too, score from round 1 of the next game', () => {
    const { state, now } = atPodium();
    const started = apply(state, now, again(host), start(host));
    const scored = apply(started, now + 3000, guess(ravi, answer(1)));
    expect(player(scored, ravi).score).toBe(1000);
  });

  it('is for the host, and only at the podium', () => {
    const { state, now } = atPodium();
    expect(apply(state, now, again(asha))).toMatchObject({ phase: 'podium', gameId: 'game-1' });
    expect(apply(revealed(), PLAY + 31000, again(host))).toMatchObject({
      phase: 'reveal',
      gameId: 'game-1',
    });
    expect(apply(playing(), PLAY, again(host))).toMatchObject({ phase: 'playing' });
  });
});

describe('host handover', () => {
  it('passes to the earliest joined connected player after 30 s', () => {
    const state = apply(lobby(asha, ravi), T0, leave(host));
    expect(apply(state, T0 + 29999, tick).hostEmail).toBe(host.email);
    const step = run(state, tick, T0 + 30000);
    expect(step.state.hostEmail).toBe(asha.email);
    expect(step.effects).toEqual([{ type: 'broadcast' }]);
    // The old host does not take it back.
    expect(apply(step.state, T0 + 31000, join(host)).hostEmail).toBe(asha.email);
  });

  it('skips players who are gone too', () => {
    const state = apply(lobby(asha, ravi), T0, leave(host), leave(asha));
    expect(apply(state, T0 + 30000, tick).hostEmail).toBe(ravi.email);
  });

  it('keeps the host who returns in time, and counts 30 s from the first leave', () => {
    const back = apply(apply(lobby(asha), T0, leave(host)), T0 + 20000, join(host));
    expect(apply(back, T0 + 60000, tick).hostEmail).toBe(host.email);

    const twice = apply(apply(lobby(asha), T0, leave(host)), T0 + 20000, leave(host));
    expect(apply(twice, T0 + 30000, tick).hostEmail).toBe(asha.email);
  });

  it('passes on when the host never connects', () => {
    const state = apply(createGame('ABC234', 'game-1', host, T0), T0, join(asha));
    expect(apply(state, T0 + 30000, tick).hostEmail).toBe(asha.email);
  });

  it('waits for someone to take it when nobody is connected', () => {
    const state = apply(lobby(asha), T0, leave(host), leave(asha));
    expect(apply(state, T0 + 60000, tick).hostEmail).toBe(host.email);
    expect(apply(state, T0 + 60000, join(asha)).hostEmail).toBe(asha.email);
  });
});

describe('viewFor', () => {
  const secrets = (state: GameState) => {
    const current = state.songs[state.round - 1] as RoundSong;
    return [current.title, current.film, current.youtubeId, String(current.appleTrackId)];
  };

  it.each([
    ['countdown', T0 + 1000],
    ['playing', PLAY + 1000],
  ])('gives nothing away during %s, even to the host or a scorer', (phase, now) => {
    const state = apply(playing(asha), now, tick, guess(asha, answer(1)));
    expect(state.phase).toBe(phase);
    for (const who of [host, asha]) {
      const view = viewFor(state, who.email);
      const json = JSON.stringify(view);
      for (const secret of secrets(state)) expect(json).not.toContain(secret);
      expect(json).not.toMatch(/"title"|"film"|"youtubeId"|@coditas/);
      expect(view.previewUrl).toBe('https://audio.example/clip0.m4a');
      expect(view.reveal).toBeNull();
      expect(view.standings).toBeNull();
      expect(view).toMatchObject({
        startsAt: PLAY,
        endsAt: PLAY + 30000,
        round: 1,
        totalRounds: 5,
      });
    }
  });

  it('shows who is who and who has got it, without points', () => {
    const state = apply(playing(asha, ravi), PLAY, leave(ravi), guess(asha, answer(1)));
    const view = viewFor(state, asha.email);
    expect(view).toMatchObject({ code: 'ABC234', phase: 'playing', youAreHost: false });
    expect(view.you).toEqual({ id: 1, score: 1000, eligible: true, points: 1000 });
    expect(view.players).toEqual([
      { id: 0, name: 'HOST', score: 0, connected: true, gotIt: false, isHost: true },
      { id: 1, name: 'ASHA', score: 1000, connected: true, gotIt: true, isHost: false },
      { id: 2, name: 'RAVI', score: 0, connected: false, gotIt: false, isHost: false },
    ]);
    expect(viewFor(state, host.email)).toMatchObject({ youAreHost: true, you: { points: null } });
  });

  it('marks a late joiner as not eligible yet', () => {
    const state = apply(playing(), PLAY, join(ravi));
    expect(viewFor(state, ravi.email).you).toMatchObject({ eligible: false, points: null });
  });

  it('reveals the song, the round scores and the standings', () => {
    const state = apply(playing(asha), PLAY, guess(asha, answer(1)), join(ravi));
    const view = viewFor(apply(state, PLAY + 30000, tick), host.email);
    expect(view.previewUrl).toBeNull();
    expect(view.reveal).toEqual({
      title: 'Secret Title a',
      film: 'Hidden Film 0',
      youtubeId: 'ytSecret0',
      previewUrl: 'https://audio.example/clip0.m4a',
      appleTrackId: 900000,
      scores: [
        { id: 1, name: 'ASHA', points: 1000 },
        { id: 0, name: 'HOST', points: 0 },
      ],
    });
    expect(view.standings).toEqual([
      { id: 1, rank: 1, name: 'ASHA', score: 1000 },
      { id: 0, rank: 2, name: 'HOST', score: 0 },
      { id: 2, rank: 2, name: 'RAVI', score: 0 },
    ]);
    expect(JSON.stringify(view)).not.toContain('@coditas');
  });

  it('reveals a song with no video', () => {
    const state = apply(revealed(), PLAY + 31000, next(host));
    const view = viewFor(apply(state, PLAY + 64000, tick), host.email);
    expect(view.reveal).toMatchObject({
      youtubeId: '',
      previewUrl: 'https://audio.example/clip1.m4a',
    });
  });

  it('shows only the final standings at the podium', () => {
    let state = lobby(asha);
    state = apply(state, T0, start(host));
    let now = T0;
    for (let round = 1; round <= 5; round++) {
      now += 33000;
      state = apply(state, now, tick, next(host));
    }
    const view = viewFor(state, asha.email);
    expect(view).toMatchObject({ phase: 'podium', previewUrl: null, reveal: null });
    expect(view.startsAt).toBeNull();
    expect(view.endsAt).toBeNull();
    expect(view.standings).toHaveLength(2);
  });

  it('has no times, clip or answers in the lobby, and no self for a stranger', () => {
    const view = viewFor(lobby(), 'nobody@coditas.com');
    expect(view).toMatchObject({
      phase: 'lobby',
      round: 0,
      totalRounds: 0,
      startsAt: null,
      endsAt: null,
      previewUrl: null,
      reveal: null,
      standings: null,
      you: null,
      youAreHost: false,
    });
  });
});

describe('purity', () => {
  it('leaves the state it was given untouched', () => {
    const state = playing(asha);
    const before = structuredClone(state);
    for (const event of [tick, guess(asha, answer(1)), join(ravi), leave(host), join(asha)]) {
      run(state, event, PLAY + 40000);
      run(state, event, PLAY);
    }
    expect(state).toEqual(before);
  });
});

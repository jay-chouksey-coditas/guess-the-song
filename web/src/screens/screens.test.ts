import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PlayerView } from '../../../server/game/protocol';
import { Podium } from './Podium';
import { Round } from './Round';
import { SignIn } from './SignIn';
import { verdict } from './verdict';

const view: PlayerView = {
  code: 'ABC234',
  phase: 'playing',
  youAreHost: true,
  you: { id: 0, score: 0, eligible: true, points: null },
  players: [],
  round: 1,
  totalRounds: 5,
  startsAt: 0,
  endsAt: 30_000,
  previewUrl: null,
  reveal: null,
  standings: null,
};
const nothing = () => {};

describe('the verdict on a guess', () => {
  const wrong = { type: 'guessResult', correct: false, points: 0, key: 2 } as const;

  it('says a wrong guess was wrong', () => {
    expect(verdict(wrong, 1)).toBe('Not that one. Try again.');
  });

  it('says a guess the server did not judge was too fast', () => {
    expect(verdict({ ...wrong, ignored: true }, 1)).toBe('Too fast, press Guess again.');
  });

  it('is cleared once another guess is sent', () => {
    expect(verdict(wrong, 2)).toBe('');
  });

  it('is nothing before an answer, or after a right one', () => {
    expect(verdict(undefined, 0)).toBe('');
    expect(verdict({ ...wrong, correct: true, points: 900 }, 1)).toBe('');
  });
});

describe('the Guess button', () => {
  const button = (open: boolean) => {
    const props = { view, serverNow: 1000, guess: undefined, send: nothing, open };
    return renderToStaticMarkup(createElement(Round, props)).match(/<button[^>]*>Guess/)?.[0];
  };

  it('works while the socket is open', () => {
    expect(button(true)).toBeDefined();
    expect(button(true)).not.toContain('disabled');
  });

  it('is disabled while it is not', () => {
    expect(button(false)).toContain('disabled');
  });
});

describe('the podium', () => {
  const podium = (youAreHost: boolean) => {
    const props = {
      view: { ...view, phase: 'podium' as const, youAreHost },
      send: nothing,
      onHome: nothing,
      onLeaderboard: nothing,
    };
    return renderToStaticMarkup(createElement(Podium, props));
  };

  it('offers the host, and only the host, another game', () => {
    expect(podium(true)).toContain('Play again');
    expect(podium(false)).not.toContain('Play again');
  });
});

describe('the sign-in card', () => {
  const card = (problem: string | null) =>
    renderToStaticMarkup(createElement(SignIn, { problem, onSignIn: nothing }));

  it.each([
    ['expired', 'Sign-in took too long'],
    ['failed', 'Sign-in did not work'],
    ['domain', 'Only @coditas.com accounts can play'],
  ])('explains %j beside the button', (problem, words) => {
    expect(card(problem)).toContain(words);
    expect(card(problem)).toContain('href="/auth/login"');
  });

  it.each([null, '', 'toString', '<b>'])('has no notice for %j', (problem) => {
    expect(card(problem)).not.toContain('notice');
    expect(card(problem)).toContain('Sign in with Potato');
  });
});

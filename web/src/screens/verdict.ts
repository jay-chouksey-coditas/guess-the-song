import type { GuessResult } from './Room';

/**
 * What to say under the guess box, or ''. `cleared` is the newest answer that a
 * later guess, or a later round, has made stale.
 */
export function verdict(result: (GuessResult & { key: number }) | undefined, cleared: number) {
  if (!result || result.key <= cleared || result.correct) return '';
  return result.ignored ? 'Too fast, press Guess again.' : 'Not that one. Try again.';
}

import type { Song } from './catalog.js';

/** Longer than any title; anything past this is not a guess. */
const MAX_GUESS = 100;

const normalise = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

const names = (song: Song) => [song.title, ...song.aliases].map(normalise);

const typosAllowed = (length: number) => (length >= 12 ? 2 : length >= 6 ? 1 : 0);

/** Levenshtein distance: insertions, deletions and substitutions. */
function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const swap = (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      row.push(Math.min(swap, (previous[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1));
    }
    previous = row;
  }
  return previous[b.length] ?? 0;
}

export function isCorrectGuess(guess: string, song: Song, catalog: Song[]): boolean {
  if (guess.length > MAX_GUESS) return false;
  const given = normalise(guess);
  if (!given) return false;
  const answers = names(song);
  if (answers.includes(given)) return true;
  // Naming another song exactly is a wrong answer, not a typo of this one.
  if (catalog.some((other) => other.id !== song.id && names(other).includes(given))) return false;
  return answers.some((answer) => distance(given, answer) <= typosAllowed(answer.length));
}

import type { Song } from './catalog.js';

/** Longer than any title; anything past this is not a guess. */
const MAX_GUESS = 100;

const normalise = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

type Names = { exact: string[]; folded: string[] };

// The catalog does not change while running, so each song is worked out once.
const known = new WeakMap<Song, Names>();

function names(song: Song): Names {
  let found = known.get(song);
  if (!found) {
    const exact = [song.title, ...song.aliases].map(normalise);
    found = { exact, folded: exact.map(fold) };
    known.set(song, found);
  }
  return found;
}

/**
 * Hindi has no one spelling in English letters. Two spellings of the same sounds
 * fold to the same text: "Tum Hee Ho" and "Tum Hi Ho", "Mitva" and "Mitwa".
 */
export function fold(text: string): string {
  return normalise(text)
    .replace(/w/g, 'v')
    .replace(/q/g, 'k')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/([a-z])\1+/g, '$1')
    .replace(/ein/g, 'en')
    .replace(/ey/g, 'e');
}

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
  if (answers.exact.includes(given)) return true;
  // Naming another song, in any spelling, is a wrong answer and not a typo of this one.
  const folded = fold(given);
  const namesAnother = catalog.some(
    (other) => other.id !== song.id && names(other).folded.includes(folded),
  );
  if (namesAnother) return false;
  if (answers.folded.includes(folded)) return true;
  return answers.exact.some((answer) => distance(given, answer) <= typosAllowed(answer.length));
}

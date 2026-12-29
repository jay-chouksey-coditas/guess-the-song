import { describe, expect, it } from 'vitest';
import type { Song } from './catalog.js';
import { isCorrectGuess } from './match.js';

function song(title: string, aliases: string[] = []): Song {
  return {
    id: title,
    title,
    aliases,
    film: 'Film',
    year: 2000,
    appleTrackId: 1,
    youtubeId: 'aaaaaaaaaaa',
  };
}

const tumHiHo = song('Tum Hi Ho');
const channa = song('Chana Mereya');
const kala = song('Kal Ho Naa Ho', ['Har Ghadi Badal Rahi Hai']);
const sanam = song('Sanam');
const long = song('Mere Sapno Ki Rani');
const sajna = song('Sajna Ve');
const sajni = song('Sajni Ve');
const catalog = [tumHiHo, channa, kala, sanam, long, sajna, sajni];

const guess = (text: string, target: Song) => isCorrectGuess(text, target, catalog);

describe('isCorrectGuess', () => {
  it('ignores case, spaces and punctuation', () => {
    expect(guess('  tum-hi ho! ', tumHiHo)).toBe(true);
  });

  it('accepts a listed alias', () => {
    expect(guess('har ghadi badal rahi hai', kala)).toBe(true);
  });

  it('forgives one typo in a title of 6 to 11 characters', () => {
    expect(guess('Channa Mereya', channa)).toBe(true);
    expect(guess('tum hi hp', tumHiHo)).toBe(true);
    expect(guess('tum hi pp', tumHiHo)).toBe(false);
  });

  it('forgives two typos from 12 characters', () => {
    expect(guess('mere sapnon ki raani', long)).toBe(true);
    expect(guess('mere sapnon ki raanii', long)).toBe(false);
  });

  it('gives a title under 6 letters no typo allowance', () => {
    expect(guess('sanam', sanam)).toBe(true);
    expect(guess('sanim', sanam)).toBe(false);
    expect(guess('sana', sanam)).toBe(false);
  });

  it("refuses another song's title even within typo distance", () => {
    expect(guess('Sajni Ve', sajna)).toBe(false);
    expect(guess('Sajni Ve', sajni)).toBe(true);
  });

  it('accepts another spelling of the same sounds', () => {
    expect(guess('Tum Hee Ho', tumHiHo)).toBe(true);
    expect(guess('Saanam', sanam)).toBe(true);
  });

  it('refuses a spelling that could be either of two songs', () => {
    const jina = song('Jeena');
    const other = song('Jina');
    const both = [jina, other];
    expect(isCorrectGuess('Jeena', jina, both)).toBe(true);
    expect(isCorrectGuess('Jina', jina, both)).toBe(false);
    expect(isCorrectGuess('Jiina', jina, both)).toBe(false);
    expect(isCorrectGuess('Jiina', other, both)).toBe(false);
  });

  it.each(['', '   ', '!!!', 'a'.repeat(500), `tum hi ho${' '.repeat(491)}`])(
    'refuses %j',
    (text) => {
      expect(guess(text, tumHiHo)).toBe(false);
    },
  );
});

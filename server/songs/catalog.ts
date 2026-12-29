import songs from './songs.json' with { type: 'json' };

export type Song = {
  id: string;
  title: string;
  aliases: string[];
  film: string;
  year: number;
  appleTrackId: number;
  /** Empty when there is no verified video. */
  youtubeId: string;
};

export function loadCatalog(): Song[] {
  return songs;
}

/** Up to `count` different songs, in random order. `random` gives numbers in [0, 1). */
export function pickSongs(catalog: Song[], count: number, random: () => number): Song[] {
  const pool = [...catalog];
  const picked: Song[] = [];
  while (picked.length < count && pool.length > 0) {
    picked.push(...pool.splice(Math.floor(random() * pool.length), 1));
  }
  return picked;
}

import { describe, expect, it } from 'vitest';
import type { PlayerSummary } from '../../../server/game/protocol';
import { tally } from './tally';

const player = (id: number, gotIt: boolean, connected: boolean): PlayerSummary => ({
  id,
  name: `p${id}`,
  score: 0,
  connected,
  gotIt,
  isHost: false,
});

describe('tally', () => {
  it('never counts more who got it than there are', () => {
    const { got, of } = tally([player(0, true, false), player(1, true, true)]);
    expect(got.map((p) => p.id)).toEqual([0, 1]);
    expect(of).toBe(2);
  });

  it('leaves out someone who left without getting it', () => {
    expect(tally([player(0, false, false), player(1, false, true)]).of).toBe(1);
  });
});

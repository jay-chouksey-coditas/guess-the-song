import type { PlayerSummary } from '../../../server/game/protocol';

/** Who has the answer, and out of how many: those here, and any who left after getting it. */
export function tally(players: PlayerSummary[]) {
  return {
    got: players.filter((p) => p.gotIt),
    of: players.filter((p) => p.connected || p.gotIt).length,
  };
}

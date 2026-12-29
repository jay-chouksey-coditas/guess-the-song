/** Where on the screen the bus goes, so that the cards above the scene never cover it. */
export type Box = { left: number; right: number; top: number; bottom: number };
type Size = { width: number; height: number };
/** The box the bus must fit, by its centre, in CSS pixels. */
export type Shot = { x: number; y: number; width: number; height: number };

/** Width over height of the bus as the camera sees it, mirrors and luggage included. */
export const BUS_ASPECT = 1.6;
const MARGIN = 10;
const MIN_WIDTH = 130;

export const sameBoxes = (a: readonly Box[], b: readonly Box[]) =>
  a.length === b.length &&
  a.every((box, i) =>
    (['left', 'right', 'top', 'bottom'] as const).every((edge) => box[edge] === b[i]?.[edge]),
  );

export function frameBus(view: Size, cards: readonly Box[]): Shot {
  const largest = Math.max(view.width * 0.46, Math.min(view.width, 420));
  let best: Shot = {
    x: view.width / 2,
    y: view.height - MIN_WIDTH / BUS_ASPECT / 2 - MARGIN,
    width: MIN_WIDTH,
    height: MIN_WIDTH / BUS_ASPECT,
  };

  // Every space between the edges of the cards and of the screen. The one that fits the largest
  // bus wins, less a little for being off the middle.
  let bestScore = MIN_WIDTH;
  const inside = (size: number, edges: number[]) =>
    [...new Set([0, size, ...edges.filter((v) => v > 0 && v < size)])].sort((a, b) => a - b);
  const columns = inside(
    view.width,
    cards.flatMap((card) => [card.left, card.right]),
  );
  const rows = inside(
    view.height,
    cards.flatMap((card) => [card.top, card.bottom]),
  );
  for (const left of columns) {
    for (const right of columns) {
      for (const top of rows) {
        for (const bottom of rows) {
          const wide = right - left - 2 * MARGIN;
          const high = bottom - top - 2 * MARGIN;
          const width = Math.min(wide, high * BUS_ASPECT, largest);
          const score = width - Math.abs((left + right) / 2 - view.width / 2) * 0.05;
          if (score <= bestScore) continue;
          const covered = cards.some(
            (card) =>
              card.left < right && card.right > left && card.top < bottom && card.bottom > top,
          );
          if (covered) continue;
          const height = width / BUS_ASPECT;
          bestScore = score;
          best = {
            x: (left + right) / 2,
            // Low in its space, which leaves the rest of it to the mountains.
            y: bottom - MARGIN - height / 2 - (high - height) * 0.2,
            width,
            height,
          };
        }
      }
    }
  }
  return best;
}

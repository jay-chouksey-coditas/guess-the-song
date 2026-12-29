/** Where on the screen the bus goes, so that the card above the scene never covers it. */
export type Box = { left: number; right: number; top: number; bottom: number };
type Size = { width: number; height: number };
/** The box the bus must fit, by its centre, in CSS pixels. */
export type Shot = { x: number; y: number; width: number; height: number };

/** Width over height of the bus as the camera sees it, with room for the mirrors and its shadow. */
export const BUS_ASPECT = 1.75;
const MARGIN = 10;
const MIN_WIDTH = 130;

export function frameBus(view: Size, card: Box | null): Shot {
  const largest = Math.min(view.width * 0.42 + 90, view.height * 0.8);
  const placeIn = (free: Box): Shot => {
    const wide = free.right - free.left - 2 * MARGIN;
    const high = free.bottom - free.top - 2 * MARGIN;
    const width = Math.min(wide, high * BUS_ASPECT, largest);
    const height = width / BUS_ASPECT;
    return {
      x: (free.left + free.right) / 2,
      // Low in its space, which leaves the rest of it to the mountains.
      y: free.bottom - MARGIN - height / 2 - Math.max(0, high - height) * 0.2,
      width,
      height,
    };
  };
  const screen = { left: 0, right: view.width, top: 0, bottom: view.height };
  if (!card) return placeIn(screen);

  const spaces = [
    // Under the card: centred on it, since a second panel may stand beside it.
    {
      left: Math.max(0, card.left - 60),
      right: Math.min(view.width, card.right + 60),
      top: card.bottom,
      bottom: view.height,
    },
    { ...screen, right: card.left },
    { ...screen, left: card.right },
  ];
  const best = spaces.map(placeIn).reduce((a, b) => (b.width > a.width ? b : a));
  if (best.width >= MIN_WIDTH) return best;
  return {
    x: view.width / 2,
    y: view.height - MIN_WIDTH / BUS_ASPECT / 2 - MARGIN,
    width: MIN_WIDTH,
    height: MIN_WIDTH / BUS_ASPECT,
  };
}

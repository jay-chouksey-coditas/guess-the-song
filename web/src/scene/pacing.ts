/** When to draw, and whether the device keeps up. Times are in milliseconds. */

/** The scenery drifts by; 30 frames a second look smooth and leave the machine to the game. */
const MOVING = 1000 / 30;
/** Parked, only the clouds and the river move. */
const PARKED = 100;
/** A screen draws on its own beat. One that comes this much early is near enough. */
const EARLY = 7;
/** The longest beat of a common screen, which is 48 Hz. */
const SLOWEST_BEAT = 21;
/** Longer than this is a hidden tab, not a slow device. */
const HIDDEN = 900;
/** Frames are held to 33.3 ms, so slow has to be clearly more than that. */
export const SLOW_FRAME = 36;

/** How long to wait between frames. */
export function frameInterval(now: { still: boolean; moving: boolean; changed: boolean }): number {
  if (now.changed) return 0;
  if (now.still) return Infinity;
  return now.moving ? MOVING : PARKED;
}

export function createPacer() {
  let last = -Infinity;
  let skipped = false;
  let held = true;
  let frame: number | undefined;
  return {
    /** Whether to draw on this tick of the screen. */
    due(now: number, interval: number): boolean {
      const gap = now - last;
      if (gap < interval - EARLY) {
        skipped = true;
        return false;
      }
      // Skipping a tick can cost one more beat than asked for. That is not the device's fault.
      const onBeat = skipped && gap <= MOVING - EARLY + SLOWEST_BEAT;
      const holding = interval > MOVING;
      frame = held || holding ? undefined : onBeat ? Math.min(gap, MOVING) : gap;
      held = holding;
      last = now;
      skipped = false;
      return true;
    },
    /** What the last frame took, unless it was held back on purpose. */
    frameMs: () => frame,
  };
}

/** Judges the device by the middle frame of each window, and only calls it slow twice in a row. */
export function createFrameWatch({ warmUp = 40, window = 90 } = {}) {
  let toSkip = warmUp;
  let slowBefore = false;
  let frames: number[] = [];
  return {
    add(ms: number): 'fine' | 'slow' | undefined {
      if (ms >= HIDDEN) return;
      if (toSkip > 0) {
        toSkip--;
        return;
      }
      frames.push(ms);
      if (frames.length < window) return;
      const middle = frames.sort((a, b) => a - b)[window >> 1] as number;
      frames = [];
      if (middle <= SLOW_FRAME) {
        slowBefore = false;
        return 'fine';
      }
      if (!slowBefore) {
        slowBefore = true;
        return;
      }
      slowBefore = false;
      toSkip = warmUp;
      return 'slow';
    },
  };
}

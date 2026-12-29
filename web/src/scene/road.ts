/** The road: a closed loop along a mountainside, with the hill inside and the valley outside. */
import { Vector3 } from 'three';

/** Tarmac from the middle to either edge, in metres. */
export const ROAD_HALF_WIDTH = 4.6;
/** The middle of the left lane, on the valley side, from the centre line. */
export const LANE = 1.95;

/** Distance of the road from the middle of the loop at an angle, and how fast that changes. */
export function roadRadius(angle: number): number {
  return (
    370 + 38 * Math.sin(3 * angle + 0.6) + 13 * Math.sin(7 * angle + 2.1) + 12 * Math.sin(2 * angle)
  );
}
function radiusSlope(angle: number): number {
  return (
    114 * Math.cos(3 * angle + 0.6) + 91 * Math.cos(7 * angle + 2.1) + 24 * Math.cos(2 * angle)
  );
}
export function roadHeight(angle: number): number {
  return 128 + 8 * Math.sin(2 * angle + 1) + 2.5 * Math.sin(5 * angle);
}
function heightSlope(angle: number): number {
  return 16 * Math.cos(2 * angle + 1) + 12.5 * Math.cos(5 * angle);
}
/** Turns a distance measured from the middle of the loop into one measured across the road. */
export function acrossRoad(angle: number, radius: number): number {
  const slope = radiusSlope(angle) / roadRadius(angle);
  return (radius - roadRadius(angle)) / Math.sqrt(1 + slope * slope);
}

/** Length of the loop up to each of these many equal angles. */
const STEPS = 4096;
const lengths = new Float64Array(STEPS + 1);
for (let i = 0; i < STEPS; i++) {
  const angle = ((i + 0.5) / STEPS) * Math.PI * 2;
  const speed = Math.hypot(roadRadius(angle), radiusSlope(angle), heightSlope(angle));
  lengths[i + 1] = (lengths[i] as number) + (speed * Math.PI * 2) / STEPS;
}
export const ROAD_LENGTH = lengths[STEPS] as number;

function angleAt(distance: number): number {
  const s = ((distance % ROAD_LENGTH) + ROAD_LENGTH) % ROAD_LENGTH;
  let low = 0;
  let high = STEPS;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if ((lengths[middle] as number) <= s) low = middle;
    else high = middle;
  }
  const from = lengths[low] as number;
  return ((low + (s - from) / ((lengths[high] as number) - from)) / STEPS) * Math.PI * 2;
}

/** A point on the centre line, and the way the road runs there. The loop repeats for ever. */
export function roadPoint(distance: number): { position: Vector3; tangent: Vector3 } {
  const angle = angleAt(distance);
  const radius = roadRadius(angle);
  const slope = radiusSlope(angle);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    position: new Vector3(radius * cos, roadHeight(angle), radius * sin),
    tangent: new Vector3(
      slope * cos - radius * sin,
      heightSlope(angle),
      slope * sin + radius * cos,
    ).normalize(),
  };
}

/** The level direction across the road, towards the valley. */
export function towardsValley(tangent: Vector3): Vector3 {
  return new Vector3(tangent.z, 0, -tangent.x).normalize();
}

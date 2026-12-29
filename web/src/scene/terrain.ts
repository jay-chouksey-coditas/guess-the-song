/** The shape of the land: a hill inside the road, a valley outside it, then ranges up to the snow. */
import { eroded, mix, noise, ridged, smoothstep } from './noise';
import { acrossRoad, roadHeight } from './road';

/** Everything below this is under water: a river winding along the valley. */
export const WATER_LEVEL = 3;
/** The land ends here, behind the last range. */
export const LAND_RADIUS = 7600;

/** Distance of the river from the middle of the loop. */
const riverRadius = (angle: number) =>
  860 + 90 * Math.sin(4 * angle + 1) + 38 * Math.sin(9 * angle + 0.4);

function valleyAndRanges(x: number, z: number, radius: number, angle: number): number {
  const floor =
    9 + 26 * eroded(x / 260, z / 260, 5) + 10 * smoothstep(0, 300, Math.abs(radius - 860));
  const river = Math.abs(radius - riverRadius(angle)) + 14 * noise(x / 40, z / 40);
  let height = mix(-3, floor, smoothstep(20, 75, river));

  const foothills = smoothstep(960, 1700, radius);
  if (foothills > 0) height += foothills * 560 * eroded(x / 820 + 3.7, z / 820 + 9.2, 9);
  const middle = smoothstep(1800, 3300, radius);
  if (middle > 0) {
    height +=
      middle *
      (640 * ridged(x / 2300 + 5.1, z / 2300 + 1.3, 5) + 430 * eroded(x / 900, z / 900, 8));
  }
  const far = smoothstep(3400, 5400, radius);
  if (far > 0) {
    height += far * (1200 * ridged(x / 3100 + 7.7, z / 3100 + 4.4, 7) + 260);
  }
  return height;
}

export function terrainHeight(x: number, z: number): number {
  const radius = Math.hypot(x, z);
  const angle = Math.atan2(z, x);
  const across = acrossRoad(angle, radius);
  const road = roadHeight(angle);
  const out = Math.abs(across);
  // The bed under the tarmac and its verges.
  const bed = road - 0.5;
  if (out < 6) return bed;

  let land: number;
  if (across > 0) {
    const bumps = eroded(x / 95, z / 95, 7) - 0.35;
    const slope = road - 0.4 - 0.62 * (out - 6) + bumps * Math.min(46, out * 0.42);
    const floor = across > 90 ? valleyAndRanges(x, z, radius, angle) : 0;
    land = mix(slope, floor, smoothstep(110, 300, across));
  } else {
    // A low verge, then a cut bank, then the hillside.
    const bank = 0.5 * smoothstep(7, 11, out) + 5.5 * smoothstep(12, 21, out);
    const rise = Math.max(0, out - 14);
    const bumps = eroded(x / 120 + 2, z / 120 + 8, 8) - 0.3;
    land = road + bank + rise * 0.36 + bumps * Math.min(80, rise * 0.75);
  }
  land += (noise(x / 2.3, z / 2.3) - 0.5) * 0.5 * smoothstep(7, 12, out);
  return mix(bed, land, smoothstep(6, 8.5, out));
}

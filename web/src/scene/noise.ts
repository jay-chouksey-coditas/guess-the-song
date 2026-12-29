/** Seeded noise: the same mountains, trees and textures on every device. */

/** A small seeded random generator (mulberry32). */
export function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SIZE = 256;
const values = new Float32Array(SIZE * SIZE);
const next = random(1947);
for (let i = 0; i < values.length; i++) values[i] = next();
const lattice = (x: number, y: number) => values[(y & 255) * SIZE + (x & 255)] as number;

/** Slope of the last `noise` call. Kept outside so that millions of calls allocate nothing. */
export let slopeX = 0;
export let slopeY = 0;

/** Smooth value noise, 0 to 1. */
export function noise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = lattice(ix, iy);
  const b = lattice(ix + 1, iy) - a;
  const c = lattice(ix, iy + 1) - a;
  const d = lattice(ix + 1, iy + 1) - a - b - c;
  slopeX = 30 * fx * fx * (fx * (fx - 2) + 1) * (b + d * uy);
  slopeY = 30 * fy * fy * (fy * (fy - 2) + 1) * (c + d * ux);
  return a + b * ux + c * uy + d * ux * uy;
}

/** Layered noise whose detail fades on steep ground, which looks worn by water. About 0 to 1.2. */
export function eroded(x: number, y: number, octaves: number): number {
  let sum = 0;
  let size = 0.5;
  let dx = 0;
  let dy = 0;
  let px = x;
  let py = y;
  for (let i = 0; i < octaves; i++) {
    const n = noise(px, py);
    dx += slopeX;
    dy += slopeY;
    sum += (size * n) / (1 + dx * dx + dy * dy);
    size *= 0.5;
    const qx = 1.6 * px - 1.2 * py;
    py = 1.2 * px + 1.6 * py;
    px = qx;
  }
  return sum;
}

/** Sharp crests with smooth flanks. About 0 to 1. */
export function ridged(x: number, y: number, octaves: number): number {
  let sum = 0;
  let size = 0.5;
  let above = 1;
  let px = x;
  let py = y;
  for (let i = 0; i < octaves; i++) {
    const crest = 1 - Math.abs(2 * noise(px, py) - 1);
    const n = crest * crest * above;
    above = Math.min(1, n * 1.6);
    sum += n * size;
    size *= 0.5;
    const qx = 1.6 * px - 1.2 * py;
    py = 1.2 * px + 1.6 * py;
    px = qx;
  }
  return sum;
}

/** Layered noise, 0 to 1, that repeats every `period` units: for textures. */
export function tiled(x: number, y: number, period: number, octaves: number, seed: number): number {
  let sum = 0;
  let size = 0.5;
  let total = 0;
  let p = period;
  let px = x;
  let py = y;
  for (let i = 0; i < octaves; i++) {
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    const fx = px - ix;
    const fy = py - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const ox = seed * 37 + i * 59;
    const oy = seed * 91 + i * 23;
    const x0 = (ix % p) + ox;
    const x1 = ((ix + 1) % p) + ox;
    const y0 = (iy % p) + oy;
    const y1 = ((iy + 1) % p) + oy;
    const top = lattice(x0, y0) * (1 - ux) + lattice(x1, y0) * ux;
    const bottom = lattice(x0, y1) * (1 - ux) + lattice(x1, y1) * ux;
    sum += (top * (1 - uy) + bottom * uy) * size;
    total += size;
    size *= 0.5;
    px *= 2;
    py *= 2;
    p *= 2;
  }
  return sum / total;
}

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
export function smoothstep(from: number, to: number, v: number): number {
  const t = clamp((v - from) / (to - from));
  return t * t * (3 - 2 * t);
}

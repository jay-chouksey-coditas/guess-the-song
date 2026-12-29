/** Textures drawn in code. Nothing is downloaded. */
import {
  CanvasTexture,
  type ColorSpace,
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  Texture,
  type TextureDataType,
  UnsignedByteType,
} from 'three';
import { clamp, mix, random, smoothstep, tiled } from './noise';

/** Yields to the page every few milliseconds, so building the scene never freezes it. */
export type Pause = () => Promise<void>;

function repeating(
  data: Uint8Array | Uint16Array,
  size: number,
  type: TextureDataType = UnsignedByteType,
): DataTexture {
  const texture = new DataTexture(data, size, size, RGBAFormat, type);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** r: soft clouds, g: ridges, b: fine soft noise, a: soft clouds again, unrelated to r. */
export async function createNoiseTexture(pause: Pause): Promise<DataTexture> {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const spread = (v: number) => clamp((v - 0.5) * 1.7 + 0.5) * 255;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const i = (y * size + x) * 4;
      data[i] = spread(tiled(u * 4, v * 4, 4, 6, 1));
      data[i + 1] = (1 - Math.abs(tiled(u * 5, v * 5, 5, 5, 2) * 2 - 1)) ** 2 * 255;
      data[i + 2] = spread(tiled(u * 24, v * 24, 24, 3, 3));
      data[i + 3] = spread(tiled(u * 7, v * 7, 7, 5, 4));
    }
    if (y % 8 === 0) await pause();
  }
  return repeating(data, size);
}

/**
 * Relief for lighting, taken from the noise texture. r: its fourth channel, g and b: the slope of
 * that across and along, in heights per repeat, a: its ridges.
 */
export async function createReliefTexture(noise: DataTexture, pause: Pause): Promise<DataTexture> {
  const size = noise.image.width;
  const from = noise.image.data as Uint8Array;
  const data = new Uint16Array(size * size * 4);
  const half = DataUtils.toHalfFloat;
  const height = (x: number, y: number) =>
    (from[((y & (size - 1)) * size + (x & (size - 1))) * 4 + 3] as number) / 255;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      data[i] = half(height(x, y));
      data[i + 1] = half(((height(x + 1, y) - height(x - 1, y)) * size) / 2);
      data[i + 2] = half(((height(x, y + 1) - height(x, y - 1)) * size) / 2);
      data[i + 3] = half((from[i + 1] as number) / 255);
    }
    if (y % 16 === 0) await pause();
  }
  return repeating(data, size, HalfFloatType);
}

/** Close-up heights. r: broken rock, g: grass, b: tarmac grit, a: gravel. */
export async function createDetailTexture(pause: Pause): Promise<DataTexture> {
  const size = 512;
  const data = new Uint8Array(size * size * 4);
  const next = random(77);

  // Rock breaks along flat faces: each cell is a plane with its own tilt.
  const cells = 9;
  const faces = Array.from({ length: cells * cells }, () => ({
    x: next(),
    y: next(),
    tiltX: next() - 0.5,
    tiltY: next() - 0.5,
    height: next(),
  }));
  const stones = 26;
  const gravel = Array.from({ length: stones * stones }, () => ({
    x: next(),
    y: next(),
    height: 0.45 + next() * 0.55,
  }));

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const i = (y * size + x) * 4;

      const warp = tiled(u * 8, v * 8, 8, 4, 5) - 0.5;
      const cx = u * cells + warp * 1.1;
      const cy = v * cells + (tiled(u * 8, v * 8, 8, 4, 6) - 0.5) * 1.1;
      let nearest = 9;
      let second = 9;
      let face = 0;
      for (let gy = Math.floor(cy) - 1; gy <= Math.floor(cy) + 1; gy++) {
        for (let gx = Math.floor(cx) - 1; gx <= Math.floor(cx) + 1; gx++) {
          const f = faces[((gy + cells) % cells) * cells + ((gx + cells) % cells)];
          if (!f) continue;
          const dx = cx - gx - f.x;
          const dy = cy - gy - f.y;
          const away = Math.hypot(dx, dy);
          if (away < nearest) {
            second = nearest;
            nearest = away;
            face = f.height * 0.5 + dx * f.tiltX + dy * f.tiltY + 0.25;
          } else if (away < second) second = away;
        }
      }
      const crack = smoothstep(0, 0.1, second - nearest);
      const grain = tiled(u * 20, v * 20, 20, 4, 7);
      data[i] = clamp(mix(0.12, face, crack) * 0.72 + grain * 0.36 - 0.05) * 255;

      const blades = tiled(u * 90, v * 30, 30, 2, 8);
      data[i + 1] =
        clamp((tiled(u * 14, v * 14, 14, 5, 9) * 0.55 + blades * 0.45 - 0.5) * 1.9 + 0.5) * 255;

      const grit = next();
      data[i + 2] =
        clamp(0.5 + (grit - 0.5) * 0.55 + (tiled(u * 6, v * 6, 6, 5, 10) - 0.5) * 0.7) * 255;

      const sx = u * stones;
      const sy = v * stones;
      let stone = 0;
      for (let gy = Math.floor(sy) - 1; gy <= Math.floor(sy) + 1; gy++) {
        for (let gx = Math.floor(sx) - 1; gx <= Math.floor(sx) + 1; gx++) {
          const g = gravel[((gy + stones) % stones) * stones + ((gx + stones) % stones)];
          if (!g) continue;
          const away = Math.hypot(sx - gx - g.x, sy - gy - g.y);
          stone = Math.max(stone, g.height * (1 - away * away * 1.9));
        }
      }
      data[i + 3] = clamp(stone * 0.8 + grain * 0.25) * 255;
    }
    if (y % 4 === 0) await pause();
  }
  return repeating(data, size);
}

/** A texture painted on a canvas. Outside a browser (tests) it stays blank. */
export function painted(
  width: number,
  height: number,
  paint: (context: CanvasRenderingContext2D) => void,
  colorSpace: ColorSpace = SRGBColorSpace,
): Texture {
  if (typeof document === 'undefined') return new Texture();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context) paint(context);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = colorSpace;
  texture.anisotropy = 8;
  return texture;
}

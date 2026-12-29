/** The bus's paintwork, windows, lamps and lettering, painted on canvases. */
import { NoColorSpace, type Texture } from 'three';
import { mix, random } from './noise';
import { painted } from './textures';

/** Half the length of the body, in metres. The front is at +HALF_LENGTH. */
export const HALF_LENGTH = 5.6;
export const HALF_WIDTH = 1.25;
/** The heights the pictures cover, in metres above the road. */
export const PAINT_FROM = 0.3;
export const PAINT_TO = 3.3;
export const AXLES = [3.05, -2.75] as const;
export const ARCH_RADIUS = 0.63;
export const AXLE_HEIGHT = 0.5;

const IVORY = '#efe6d2';
const RED = '#a81c16';
const DEEP_RED = '#7c120f';
const GOLD = '#e8a013';

type Pen = CanvasRenderingContext2D;
/** Colour, and how each part reflects: green is roughness, blue is metalness. */
export type Paint = { map: Texture; surface: Texture };

const GLOSS = '#004800';
const GLASS = '#000a00';
const MATT = '#00b400';
const CHROME = '#0038e0';

/** Draws in metres: x to the right and y up. */
function inMetres(c: Pen, scale: number) {
  c.setTransform(scale, 0, 0, -scale, 0, (PAINT_TO - PAINT_FROM) * scale);
  c.translate(0, -PAINT_FROM);
}
function box(c: Pen, x: number, y: number, w: number, h: number, r = 0) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}
function write(
  c: Pen,
  text: string,
  x: number,
  y: number,
  size: number,
  font: string,
  colour: string,
  maxWidth?: number,
) {
  c.save();
  c.translate(x, y);
  // Canvas fonts are too coarse below a pixel, so they are set large and scaled down.
  c.scale(size / 100, -size / 100);
  c.font = `${font.replace('$', '100px')}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = colour;
  c.fillText(text, 0, 0, maxWidth === undefined ? undefined : (maxWidth * 100) / size);
  c.restore();
}

/** Road dust, thickest near the ground. */
function dust(c: Pen, width: number, seed: number) {
  const next = random(seed);
  const low = c.createLinearGradient(0, 0.36, 0, 1.25);
  low.addColorStop(0, 'rgba(128,106,78,0.62)');
  low.addColorStop(0.4, 'rgba(128,106,78,0.22)');
  low.addColorStop(1, 'rgba(128,106,78,0)');
  c.fillStyle = low;
  c.fillRect(0, 0.3, width, 1);
  for (let i = 0; i < 900; i++) {
    const y = 0.36 + next() ** 2.2 * 1.6;
    c.fillStyle = `rgba(112,92,66,${0.03 + next() * 0.09})`;
    c.fillRect(next() * width, y, 0.01 + next() * 0.09, 0.008 + next() * 0.05);
  }
}

/** What shows through a side window: seats, curtains, people and the windows across the aisle. */
function cabin(c: Pen, x: number, y: number, w: number, h: number, seed: number) {
  const next = random(seed);
  c.save();
  box(c, x, y, w, h, 0.05);
  c.clip();
  const depth = c.createLinearGradient(0, y + h, 0, y);
  depth.addColorStop(0, '#0d1114');
  depth.addColorStop(0.25, '#1b242a');
  depth.addColorStop(0.7, '#11171b');
  depth.addColorStop(1, '#07090b');
  c.fillStyle = depth;
  c.fillRect(x, y, w, h);
  // Daylight through the far windows.
  const far = c.createLinearGradient(0, y + h * 0.9, 0, y + h * 0.3);
  far.addColorStop(0, 'rgba(120,150,168,0.55)');
  far.addColorStop(1, 'rgba(92,108,96,0.35)');
  c.fillStyle = far;
  box(c, x + w * 0.1, y + h * 0.34, w * 0.36, h * 0.46, 0.04);
  c.fill();
  box(c, x + w * 0.54, y + h * 0.34, w * 0.36, h * 0.46, 0.04);
  c.fill();
  for (let seat = 0; seat < 2; seat++) {
    const sx = x + w * (0.2 + seat * 0.5) + next() * 0.04;
    if (next() < 0.62) {
      c.fillStyle = ['#33241d', '#2a1c17', '#3b2a21'][seat] ?? '#33241d';
      c.beginPath();
      c.ellipse(sx + 0.16, y + h * 0.47, 0.085, 0.115, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = ['#6d2f3c', '#2f5a63', '#7a6330', '#3d3f66'][Math.floor(next() * 4)] ?? '';
      box(c, sx - 0.02, y - 0.1, 0.36, h * 0.34 + 0.1, 0.12);
      c.fill();
    }
    // Seat backs with white covers on the headrests.
    c.fillStyle = '#4c1a1e';
    box(c, sx - 0.16, y - 0.1, 0.2, h * 0.52 + 0.1, 0.07);
    c.fill();
    c.fillStyle = '#6e6a60';
    box(c, sx - 0.16, y + h * 0.36, 0.2, h * 0.17, 0.05);
    c.fill();
  }
  // Curtains tied back at the edges.
  for (const side of [0, 1]) {
    const wide = 0.13 + next() * 0.08;
    for (let fold = 0; fold < 5; fold++) {
      const t = fold / 5;
      c.fillStyle = `rgb(${mix(92, 60, fold % 2)},${mix(50, 30, fold % 2)},${mix(30, 19, fold % 2)})`;
      const fx = side ? x + w - wide * (1 - t) : x + wide * t;
      c.fillRect(fx, y, wide / 5 + 0.004, h);
    }
  }
  // Tint, darker at the top, and one soft streak of light.
  const tint = c.createLinearGradient(0, y + h, 0, y);
  tint.addColorStop(0, 'rgba(6,12,16,0.78)');
  tint.addColorStop(0.35, 'rgba(8,16,20,0.6)');
  tint.addColorStop(1, 'rgba(8,16,20,0.5)');
  c.fillStyle = tint;
  c.fillRect(x, y, w, h);
  c.fillStyle = 'rgba(190,215,228,0.07)';
  c.beginPath();
  c.moveTo(x + w * 0.5, y + h);
  c.lineTo(x + w * 0.86, y + h);
  c.lineTo(x + w * 0.52, y);
  c.lineTo(x + w * 0.16, y);
  c.fill();
  c.restore();
}

/** One side. `right` is the driver's side in India; the door is on the left. */
export function paintSide(right: boolean): Paint {
  const length = HALF_LENGTH * 2;
  const width = 2048;
  const scale = width / length;
  const height = Math.round((PAINT_TO - PAINT_FROM) * scale);
  /** A stretch between two places along the bus, as [left edge, width] in the picture. */
  const span = (back: number, front: number): [number, number] =>
    right ? [back + HALF_LENGTH, front - back] : [HALF_LENGTH - front, front - back];
  const at = (z: number) => (right ? z + HALF_LENGTH : HALF_LENGTH - z);

  const windows: [number, number][] = [];
  for (let z = -4.95; z < 3.4; z += 1.42) windows.push([z, z + 1.36]);
  const door: [number, number] = [4.0, 4.92];

  const cutArches = (c: Pen) => {
    c.globalCompositeOperation = 'destination-out';
    c.fillStyle = '#000';
    for (const z of AXLES) {
      c.beginPath();
      c.arc(at(z), AXLE_HEIGHT, ARCH_RADIUS, 0, Math.PI * 2);
      c.fill();
    }
    c.globalCompositeOperation = 'source-over';
  };

  const map = painted(width, height, (c) => {
    inMetres(c, scale);
    c.fillStyle = IVORY;
    c.fillRect(0, 0, length, 4);

    // A red sweep rising to the back, edged in gold.
    const sweep = (lift: number, colour: string) => {
      c.fillStyle = colour;
      c.beginPath();
      c.moveTo(at(5.7), 0.2);
      c.lineTo(at(5.7), 0.92 + lift);
      c.bezierCurveTo(at(3.2), 1.0 + lift, at(0.6), 0.98 + lift, at(-1.6), 1.34 + lift);
      c.bezierCurveTo(at(-3.4), 1.66 + lift, at(-4.4), 2.5 + lift, at(-4.9), 3.5);
      c.lineTo(at(-5.7), 3.5);
      c.lineTo(at(-5.7), 0.2);
      c.fill();
    };
    sweep(0.15, GOLD);
    sweep(0.085, IVORY);
    sweep(0.045, RED);
    const shade = c.createLinearGradient(0, 0.3, 0, 1.4);
    shade.addColorStop(0, 'rgba(70,8,6,0.75)');
    shade.addColorStop(1, 'rgba(70,8,6,0)');
    c.fillStyle = shade;
    c.fillRect(0, 0.3, length, 0.62);

    // Black band behind the glass, so the windows read as one strip.
    c.fillStyle = '#0a0c0e';
    const [bandAt, bandWide] = span(-5.05, 3.92);
    box(c, bandAt, 1.5, bandWide, 1.3, 0.1);
    c.fill();
    windows.forEach(([from, to], i) => {
      const [x, w] = span(from, to - 0.03);
      cabin(c, x, 1.56, w, 1.18, 30 + i * 7 + (right ? 0 : 50));
      // Sliding pane.
      c.strokeStyle = '#1d2326';
      c.lineWidth = 0.022;
      c.beginPath();
      c.moveTo(x + w / 2, 1.56);
      c.lineTo(x + w / 2, 2.74);
      c.stroke();
    });

    if (right) {
      // Driver's window, deeper than the rest.
      c.fillStyle = '#0a0c0e';
      const [x, w] = span(3.98, 5.12);
      box(c, x, 1.28, w, 1.52, 0.12);
      c.fill();
      cabin(c, x + 0.05, 1.33, w - 0.1, 1.41, 5);
    } else {
      const [x, w] = span(...door);
      c.fillStyle = '#0a0c0e';
      box(c, x - 0.03, 0.42, w + 0.06, 2.38, 0.08);
      c.fill();
      cabin(c, x + 0.05, 0.98, w - 0.1, 1.74, 9);
      c.fillStyle = RED;
      box(c, x + 0.03, 0.46, w - 0.06, 0.48, 0.04);
      c.fill();
      c.fillStyle = '#c9ccd0';
      box(c, x + w - 0.16, 1.1, 0.045, 0.7, 0.02);
      c.fill();
    }

    // Panel gaps: a dark line with light catching its lower lip.
    const seam = (x1: number, y1: number, x2: number, y2: number) => {
      c.lineWidth = 0.014;
      c.strokeStyle = 'rgba(25,8,6,0.75)';
      c.beginPath();
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
      c.stroke();
      c.lineWidth = 0.007;
      c.strokeStyle = 'rgba(255,240,220,0.25)';
      c.beginPath();
      c.moveTo(x1 + 0.01, y1 - 0.011);
      c.lineTo(x2 + 0.01, y2 - 0.011);
      c.stroke();
    };
    seam(at(-5.6), 1.42, at(3.9), 1.42);
    seam(0, 2.88, length, 2.88);
    for (const z of [-1.95, -0.65, 0.65, 1.95]) seam(at(z), 0.45, at(z), 1.02);
    seam(at(-1.95), 1.02, at(2.3), 1.02);
    seam(at(-1.95), 0.45, at(2.3), 0.45);
    c.fillStyle = '#17191b';
    for (const z of [-1.3, 0, 1.3]) {
      box(c, at(z) - 0.1, 0.9, 0.2, 0.05, 0.02);
      c.fill();
    }
    // Engine louvres.
    const [grilleAt, grilleWide] = span(-5.2, -3.95);
    c.fillStyle = '#140807';
    box(c, grilleAt, 0.62, grilleWide, 0.52, 0.05);
    c.fill();
    c.fillStyle = '#5c1511';
    for (let y = 0.66; y < 1.1; y += 0.062)
      c.fillRect(grilleAt + 0.04, y, grilleWide - 0.08, 0.026);
    // Side lamps.
    for (const z of [-4.6, -1.7, 0.1, 1.9, 4.3]) {
      c.fillStyle = '#ff9a1f';
      box(c, at(z) - 0.06, 0.52, 0.12, 0.05, 0.02);
      c.fill();
    }

    write(
      c,
      'BOLLYWOOD EXPRESS',
      at(1.95),
      1.31,
      0.2,
      'italic 900 $ Georgia, serif',
      DEEP_RED,
      3.3,
    );
    write(c, '\u266B', at(3.6), 1.3, 0.24, '700 $ sans-serif', GOLD);
    write(c, 'TOURIST', at(-4.35), 1.29, 0.15, '800 $ Arial, sans-serif', IVORY);
    write(c, 'ALL INDIA PERMIT', at(0.2), 3.02, 0.13, '700 $ Arial, sans-serif', DEEP_RED);

    dust(c, length, right ? 3 : 4);
    cutArches(c);
  });

  const surface = painted(
    width / 2,
    height / 2,
    (c) => {
      inMetres(c, scale / 2);
      c.fillStyle = GLOSS;
      c.fillRect(0, 0, length, 4);
      c.fillStyle = GLASS;
      const [x, w] = span(-5.05, 3.92);
      c.fillRect(x, 1.5, w, 1.3);
      const [fx, fw] = span(3.98, 5.12);
      if (right) c.fillRect(fx, 1.28, fw, 1.52);
      else {
        const [dx, dw] = span(...door);
        c.fillRect(dx, 0.98, dw, 1.8);
      }
      c.fillStyle = MATT;
      c.fillRect(0, 0.2, length, 0.3);
    },
    NoColorSpace,
  );
  return { map, surface };
}

/** The windscreen, destination board, grille and the wells the lamps sit in. */
export function paintFront(): Paint {
  const width = 768;
  const across = HALF_WIDTH * 2;
  const scale = width / across;
  const height = Math.round((PAINT_TO - PAINT_FROM) * scale);
  const mid = HALF_WIDTH;
  const screen = (c: Pen, grow: number) => {
    c.beginPath();
    c.moveTo(0.03 - grow, 2.7 + grow);
    c.lineTo(across - 0.03 + grow, 2.7 + grow);
    c.lineTo(across - 0.01 + grow, 1.5);
    c.quadraticCurveTo(across - 0.02, 1.27 - grow, across - 0.3, 1.24 - grow);
    c.quadraticCurveTo(mid, 1.16 - grow, 0.3, 1.24 - grow);
    c.quadraticCurveTo(0.02, 1.27 - grow, 0.01 - grow, 1.5);
    c.closePath();
  };
  const map = painted(width, height, (c) => {
    inMetres(c, scale);
    c.fillStyle = IVORY;
    c.fillRect(0, 0, across, 4);
    c.fillStyle = GOLD;
    c.fillRect(0, 0, across, 1.16);
    c.fillStyle = RED;
    c.beginPath();
    c.moveTo(-1, 0);
    c.lineTo(-1, 1.14);
    c.quadraticCurveTo(mid, 1.02, across + 1, 1.14);
    c.lineTo(across + 1, 0);
    c.fill();

    // Destination board.
    c.fillStyle = '#08090a';
    box(c, 0.16, 2.76, across - 0.32, 0.4, 0.07);
    c.fill();
    write(c, 'BOLLYWOOD EXPRESS', mid, 3.02, 0.17, '700 $ Consolas, monospace', '#ffb52e', 2.0);
    write(c, 'MUMBAI - MANALI', mid, 2.85, 0.12, '700 $ Consolas, monospace', '#ffc65c', 1.5);
    c.fillStyle = 'rgba(8,9,10,0.45)';
    for (let x = 0.16; x < across - 0.16; x += 0.02) c.fillRect(x, 2.76, 0.006, 0.4);

    // Windscreen with the cab behind it.
    screen(c, 0.045);
    c.fillStyle = '#08090a';
    c.fill();
    c.save();
    screen(c, 0);
    c.clip();
    const depth = c.createLinearGradient(0, 2.7, 0, 1.2);
    depth.addColorStop(0, '#0b0f12');
    depth.addColorStop(0.45, '#1e282d');
    depth.addColorStop(1, '#0a0c0d');
    c.fillStyle = depth;
    c.fillRect(0, 1, across, 2);
    // The aisle, with daylight at the back window.
    c.fillStyle = 'rgba(132,160,172,0.5)';
    box(c, mid - 0.3, 1.95, 0.6, 0.32, 0.04);
    c.fill();
    c.fillStyle = 'rgba(100,124,132,0.32)';
    for (const side of [0.1, across - 0.55]) {
      box(c, side, 1.85, 0.45, 0.5, 0.05);
      c.fill();
    }
    for (const [x, y, s] of [
      [0.62, 1.62, 1],
      [1.0, 1.66, 0.8],
      [1.62, 1.66, 0.8],
      [2.02, 1.62, 1],
    ] as const) {
      c.fillStyle = '#4a191d';
      box(c, x - 0.16 * s, 1.2, 0.32 * s, y - 1.2 + 0.34 * s, 0.08);
      c.fill();
      c.fillStyle = '#5f5c54';
      box(c, x - 0.13 * s, y + 0.12 * s, 0.26 * s, 0.2 * s, 0.05);
      c.fill();
    }
    // Driver, on the right of the bus: the left of this picture.
    c.fillStyle = '#7f8a94';
    box(c, 0.36, 1.2, 0.52, 0.5, 0.17);
    c.fill();
    c.fillStyle = '#5b3c2c';
    c.beginPath();
    c.ellipse(0.62, 1.86, 0.1, 0.135, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#17120f';
    c.beginPath();
    c.ellipse(0.62, 1.93, 0.108, 0.085, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#0b0b0b';
    c.lineWidth = 0.035;
    c.beginPath();
    c.ellipse(0.62, 1.42, 0.24, 0.13, 0, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = '#121416';
    c.beginPath();
    c.moveTo(0, 1.0);
    c.lineTo(0, 1.4);
    c.quadraticCurveTo(mid, 1.34, across, 1.4);
    c.lineTo(across, 1.0);
    c.fill();
    c.fillStyle = 'rgba(8,16,20,0.38)';
    c.fillRect(0, 1, across, 2);
    // Tinted strip and the light on the glass.
    const strip = c.createLinearGradient(0, 2.72, 0, 2.3);
    strip.addColorStop(0, 'rgba(4,20,28,0.92)');
    strip.addColorStop(1, 'rgba(4,20,28,0)');
    c.fillStyle = strip;
    c.fillRect(0, 2.2, across, 0.6);
    c.fillStyle = 'rgba(190,215,225,0.09)';
    c.beginPath();
    c.moveTo(1.35, 2.75);
    c.lineTo(2.15, 2.75);
    c.lineTo(1.5, 1.1);
    c.lineTo(0.85, 1.1);
    c.fill();
    c.restore();
    c.fillStyle = '#08090a';
    c.fillRect(mid - 0.012, 1.18, 0.024, 1.52);

    // Grille and badge.
    c.fillStyle = '#0c0d0e';
    box(c, 0.66, 0.74, across - 1.32, 0.24, 0.06);
    c.fill();
    c.fillStyle = '#8f9498';
    for (const y of [0.79, 0.85, 0.91]) c.fillRect(0.7, y, across - 1.4, 0.012);
    c.fillStyle = '#d9dcde';
    c.beginPath();
    c.arc(mid, 0.86, 0.1, 0, Math.PI * 2);
    c.fill();
    write(c, '\u266B', mid, 0.855, 0.16, '700 $ sans-serif', RED);
    // Lamp wells.
    for (const side of [0, 1]) {
      c.save();
      if (side) {
        c.translate(across, 0);
        c.scale(-1, 1);
      }
      c.fillStyle = '#101214';
      c.beginPath();
      c.moveTo(0.02, 0.98);
      c.quadraticCurveTo(0.3, 1.0, 0.6, 0.92);
      c.lineTo(0.56, 0.72);
      c.quadraticCurveTo(0.3, 0.66, 0.02, 0.72);
      c.fill();
      c.fillStyle = '#17191b';
      box(c, 0.1, 0.44, 0.42, 0.17, 0.05);
      c.fill();
      c.restore();
    }
    // Bumper lines and number plate.
    c.strokeStyle = 'rgba(30,6,4,0.8)';
    c.lineWidth = 0.014;
    c.beginPath();
    c.moveTo(0, 0.655);
    c.lineTo(across, 0.655);
    c.stroke();
    c.fillStyle = '#17191b';
    box(c, 0.62, 0.42, across - 1.24, 0.2, 0.04);
    c.fill();
    c.fillStyle = '#f3c51b';
    box(c, mid - 0.3, 0.45, 0.6, 0.14, 0.015);
    c.fill();
    write(c, 'MH 12 BW 1995', mid, 0.518, 0.1, '700 $ Arial, sans-serif', '#111', 0.54);
    dust(c, across, 6);
  });
  const surface = painted(
    width / 2,
    height / 2,
    (c) => {
      inMetres(c, scale / 2);
      c.fillStyle = GLOSS;
      c.fillRect(0, 0, across, 4);
      c.fillStyle = GLASS;
      screen(c, 0.04);
      c.fill();
      c.fillRect(0.16, 2.76, across - 0.32, 0.4);
      c.fillStyle = CHROME;
      c.beginPath();
      c.arc(mid, 0.86, 0.1, 0, Math.PI * 2);
      c.fill();
    },
    NoColorSpace,
  );
  return { map, surface };
}

export function paintBack(): Paint {
  const width = 512;
  const across = HALF_WIDTH * 2;
  const scale = width / across;
  const height = Math.round((PAINT_TO - PAINT_FROM) * scale);
  const mid = HALF_WIDTH;
  const map = painted(width, height, (c) => {
    inMetres(c, scale);
    c.fillStyle = RED;
    c.fillRect(0, 0, across, 4);
    c.fillStyle = '#0a0c0e';
    box(c, 0.25, 1.85, across - 0.5, 0.85, 0.12);
    c.fill();
    cabin(c, 0.3, 1.9, across - 0.6, 0.75, 71);
    write(c, 'HORN OK PLEASE', mid + 0.3, 1.6, 0.2, '900 $ Georgia, serif', GOLD, 1.6);
    c.fillStyle = '#1a0605';
    box(c, 0.5, 0.85, across - 1, 0.5, 0.05);
    c.fill();
    c.fillStyle = '#5c1511';
    for (let y = 0.9; y < 1.3; y += 0.07) c.fillRect(0.55, y, across - 1.1, 0.03);
    for (const x of [0.08, across - 0.34]) {
      c.fillStyle = '#0d0d0e';
      box(c, x - 0.03, 0.62, 0.32, 0.67, 0.06);
      c.fill();
      c.fillStyle = '#d4241a';
      box(c, x, 0.95, 0.26, 0.3, 0.05);
      c.fill();
      c.fillStyle = '#ff9a1f';
      box(c, x, 0.78, 0.26, 0.14, 0.04);
      c.fill();
      c.fillStyle = '#e9e6df';
      box(c, x, 0.65, 0.26, 0.1, 0.03);
      c.fill();
    }
    c.fillStyle = '#f3c51b';
    box(c, mid - 0.3, 0.5, 0.6, 0.15, 0.015);
    c.fill();
    write(c, 'MH 12 BW 1995', mid, 0.573, 0.1, '700 $ Arial, sans-serif', '#111', 0.54);
    dust(c, across, 8);
  });
  const surface = painted(
    64,
    64,
    (c) => {
      c.fillStyle = GLOSS;
      c.fillRect(0, 0, 64, 64);
    },
    NoColorSpace,
  );
  return { map, surface };
}

/** The dark under the bus, where little of the sky's light gets in. */
export function paintGloom(): Texture {
  return painted(64, 128, (c) => {
    c.filter = 'blur(7px)';
    c.fillStyle = 'rgba(0,0,0,0.9)';
    c.fillRect(13, 13, 38, 102);
  });
}

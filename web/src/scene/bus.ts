/** The bus: an Indian tourist coach, built and painted in code. Its front is +z and its left +x. */
import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type Object3D,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { inAir } from './atmosphere';
import {
  ARCH_RADIUS,
  AXLE_HEIGHT,
  AXLES,
  HALF_LENGTH,
  HALF_WIDTH,
  PAINT_FROM,
  PAINT_TO,
  type Paint,
  paintBack,
  paintFront,
  paintGloom,
  paintSide,
} from './busPaint';
import { clamp, mix, random } from './noise';
import { LANE, roadPoint } from './road';
import type { Pause } from './textures';

export const WHEEL_RADIUS = 0.5;
const UP = new Vector3(0, 1, 0);

// ---- Body: rounded outlines stacked from the skirt to the roof ----

type Level = { y: number; inset: number };
const ROOF_BEND = 0.32;
const ROOF_START = 2.95;
const LEVELS: Level[] = [
  { y: 0.36, inset: 0.07 },
  { y: 0.4, inset: 0.025 },
  { y: 0.46, inset: 0.005 },
  ...[0.65, 0.85, 1.05, 1.25, 1.45, 1.7, 1.95, 2.2, 2.45, 2.7, ROOF_START].map((y) => ({
    y,
    // The sides lean in a little above the waist.
    inset: 0.05 * clamp((y - 1.3) / 1.65) ** 2,
  })),
  ...Array.from({ length: 8 }, (_, i) => {
    const bend = ((i + 1) / 8) * (Math.PI / 2);
    return {
      y: ROOF_START + ROOF_BEND * Math.sin(bend),
      inset: 0.05 + ROOF_BEND * (1 - Math.cos(bend)),
    };
  }),
];

/** How far the front leans back at a height. */
const lean = (y: number) => 0.42 * clamp((y - 1.2) / 1.9) ** 1.35 + 0.05 * clamp((0.7 - y) / 0.35);

/**
 * A point on an outline. `along` runs from 0 to 8 around it, by quarters: front, corner, left side,
 * corner, back, corner, right side, corner.
 */
function outline(along: number, { y, inset }: Level): Vector3 {
  const half = HALF_WIDTH - inset;
  const front = HALF_LENGTH - inset - lean(y);
  const back = -HALF_LENGTH + inset * 0.7 + 0.1 * clamp((y - 1.4) / 1.7);
  const a = ((along % 8) + 8) % 8;
  const part = Math.floor(a);
  const t = a - part;
  const bend = Math.max(0.02, (part === 1 || part === 7 || part === 0 ? 0.36 : 0.2) - inset * 0.8);
  const frontBend = Math.max(0.02, 0.36 - inset * 0.8);
  const backBend = Math.max(0.02, 0.2 - inset * 0.8);
  const corner = (sx: number, sz: number, from: number) => {
    const turn = from + t * (Math.PI / 2);
    return [
      sx * (half - bend) + Math.sin(turn) * bend,
      (sz > 0 ? front - bend : back + bend) + Math.cos(turn) * bend,
    ] as const;
  };
  let x: number;
  let z: number;
  if (part === 0) [x, z] = [mix(-half + frontBend, half - frontBend, t), front];
  else if (part === 1) [x, z] = corner(1, 1, 0);
  else if (part === 2) [x, z] = [half, mix(front - frontBend, back + backBend, t)];
  else if (part === 3) [x, z] = corner(1, -1, Math.PI / 2);
  else if (part === 4) [x, z] = [mix(half - backBend, -half + backBend, t), back];
  else if (part === 5) [x, z] = corner(-1, -1, Math.PI);
  else if (part === 6) [x, z] = [-half, mix(back + backBend, front - frontBend, t)];
  else [x, z] = corner(-1, 1, Math.PI * 1.5);
  // The front bows forward in the middle.
  z -= 0.1 * (x / HALF_WIDTH) ** 2 * clamp((z - 4) / 1.2);
  return new Vector3(x, y, z);
}

/** One wall, from one corner's middle to the next. `u` places its picture. */
function wall(from: number, to: number, u: (p: Vector3) => number): BufferGeometry {
  const stops: number[] = [];
  for (let part = Math.floor(from); part < to; part++) {
    const pieces = part % 2 === 0 ? 14 : 10;
    for (let i = 0; i < pieces; i++) stops.push(part + i / pieces);
  }
  const around = [...stops.filter((s) => s >= from && s < to), to];
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  around.forEach((along, i) => {
    LEVELS.forEach((level, j) => {
      const p = outline(along, level);
      const side = outline(along + 0.004, level).sub(outline(along - 0.004, level));
      const above = outline(along, LEVELS[Math.min(j + 1, LEVELS.length - 1)] as Level);
      const below = outline(along, LEVELS[Math.max(j - 1, 0)] as Level);
      const n = side.cross(above.sub(below)).normalize();
      position.push(p.x, p.y, p.z);
      normal.push(n.x, n.y, n.z);
      uv.push(u(p), (p.y - PAINT_FROM) / (PAINT_TO - PAINT_FROM));
      if (i < around.length - 1 && j < LEVELS.length - 1) {
        const a = i * LEVELS.length + j;
        const b = a + LEVELS.length;
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    });
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

/** The roof between the bends: slightly domed, with pressed ribs. */
function roof(): BufferGeometry {
  const edge = LEVELS[LEVELS.length - 1] as Level;
  const rows = 6;
  const position: number[] = [];
  const index: number[] = [];
  const steps = 96;
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    for (let i = 0; i <= steps; i++) {
      const p = outline((i / steps) * 8, edge);
      position.push(p.x * (1 - t), edge.y + 0.05 * (1 - (1 - t) ** 2), mix(p.z, p.z * 0.9, t));
      if (i < steps && j < rows) {
        const a = j * (steps + 1) + i;
        index.push(a, a + 1, a + steps + 1, a + steps + 1, a + 1, a + steps + 2);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

// ---- Fittings: many small parts, merged by material ----

class Parts {
  private list: BufferGeometry[] = [];

  add(geometry: BufferGeometry, color: number, x = 0, y = 0, z = 0, turn?: Euler): this {
    const part = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    geometry.dispose();
    for (const name of Object.keys(part.attributes)) {
      if (name !== 'position' && name !== 'normal') part.deleteAttribute(name);
    }
    if (turn) part.applyMatrix4(new Matrix4().makeRotationFromEuler(turn));
    part.translate(x, y, z);
    const count = part.getAttribute('position').count;
    // Linear light values, as vertex colours are read.
    const linear = [16, 8, 0].map((shift) => (((color >> shift) & 255) / 255) ** 2.2);
    part.setAttribute(
      'color',
      new Float32BufferAttribute(
        Array.from({ length: count * 3 }, (_, i) => linear[i % 3] ?? 0),
        3,
      ),
    );
    this.list.push(part);
    return this;
  }

  /** A round bar between two points. */
  bar(from: Vector3, to: Vector3, radius: number, color: number): this {
    const along = to.clone().sub(from);
    const geometry = new CylinderGeometry(radius, radius, along.length(), 8);
    geometry.applyQuaternion(new Quaternion().setFromUnitVectors(UP, along.clone().normalize()));
    const middle = from.clone().add(to).multiplyScalar(0.5);
    return this.add(geometry, color, middle.x, middle.y, middle.z);
  }

  mesh(material: MeshStandardMaterial): Mesh {
    const merged = mergeGeometries(this.list);
    for (const part of this.list) part.dispose();
    return new Mesh(merged, material);
  }
}

const BLACK = 0x17181a;
const STEEL = 0xc4c8cb;

function* fittings(solid: Parts, chrome: Parts, lamps: Parts): Generator<void> {
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const onFront = (x: number, y: number) => {
    const half = HALF_WIDTH - 0.36;
    const over = Math.max(0, Math.abs(x) - half);
    return (
      HALF_LENGTH -
      lean(y) -
      0.1 * (x / HALF_WIDTH) ** 2 -
      (0.36 - Math.sqrt(0.36 ** 2 - over ** 2))
    );
  };

  // Underneath: dark, so that the wheel arches look into shadow.
  solid.add(new BoxGeometry(1.75, 0.95, 10.4), 0x0b0b0c, 0, 0.86, 0);
  for (const [from, to] of [
    [-5.3, -3.42],
    [-2.08, 2.38],
    [3.72, 5.2],
  ] as const) {
    solid.add(new BoxGeometry(2.36, 0.06, to - from), 0x0b0b0c, 0, 0.4, (from + to) / 2);
  }
  for (const z of AXLES) {
    solid.add(
      new CylinderGeometry(0.08, 0.08, 1.9, 10),
      0x222222,
      0,
      AXLE_HEIGHT,
      z,
      new Euler(0, 0, Math.PI / 2),
    );
    for (const side of [-1, 1]) {
      solid.add(
        new TorusGeometry(ARCH_RADIUS, 0.032, 8, 36, Math.PI * 1.08),
        BLACK,
        side * (HALF_WIDTH - 0.008),
        AXLE_HEIGHT,
        z,
        new Euler(-0.04 * Math.PI * side, (side * Math.PI) / 2, 0, 'YXZ'),
      );
      // Mudflap.
      solid.add(new BoxGeometry(0.36, 0.42, 0.02), 0x0e0e0f, side * 1.02, 0.37, z - 0.68);
    }
  }

  yield;
  // Lamps.
  for (const side of [-1, 1]) {
    for (const [x, y, radius] of [
      [0.79, 0.835, 0.092],
      [1.0, 0.84, 0.082],
      [0.93, 0.525, 0.06],
    ] as const) {
      const z = onFront(x, y) - 0.005;
      chrome.add(new TorusGeometry(radius, 0.014, 8, 28), STEEL, side * x, y, z + 0.008);
      lamps.add(
        new SphereGeometry(radius * 0.96, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
        0xdfe6ea,
        side * x,
        y,
        z - radius * 0.45,
        new Euler(Math.PI / 2, 0, 0),
      );
    }
    // Bulbs behind the glass.
    for (const [x, y] of [
      [0.79, 0.835],
      [1.0, 0.84],
    ] as const) {
      solid.add(new SphereGeometry(0.034, 12, 8), 0xffffff, side * x, y, onFront(x, y) + 0.034);
    }
    solid.add(
      new RoundedBoxGeometry(0.15, 0.1, 0.05, 2, 0.02),
      0xff8a12,
      side * 1.175,
      0.85,
      5.31,
      new Euler(0, side * 0.95, 0),
    );
    // Marker lamps over the windscreen.
    for (const x of [0.45, 0.95]) {
      solid.add(new RoundedBoxGeometry(0.1, 0.035, 0.05, 2, 0.015), 0xffa01e, side * x, 3.21, 4.98);
    }

    yield;
    // Mirrors on bent arms.
    const arm = [v(1.1, 2.9, 5.05), v(1.42, 2.95, 5.52), v(1.5, 2.72, 5.68), v(1.5, 2.5, 5.68)].map(
      (p) => v(p.x * side, p.y, p.z),
    );
    for (let i = 0; i < 3; i++) solid.bar(arm[i] as Vector3, arm[i + 1] as Vector3, 0.022, BLACK);
    solid.add(new RoundedBoxGeometry(0.24, 0.46, 0.13, 4, 0.055), BLACK, side * 1.5, 2.28, 5.69);
    chrome.add(new BoxGeometry(0.18, 0.38, 0.01), 0xdfe8ee, side * 1.5, 2.28, 5.62);

    // Wipers.
    const foot = v(side * 0.2, 1.2, onFront(0.2, 1.2) + 0.03);
    const tip = v(side * 0.86, 1.78, onFront(0.86, 1.78) + 0.03);
    solid.bar(foot, tip, 0.011, BLACK);
    solid.bar(
      v(side * 0.5, 1.92, onFront(0.5, 1.92) + 0.018),
      v(side * 1.02, 1.42, onFront(1.02, 1.42) + 0.018),
      0.012,
      BLACK,
    );
    // Door and tank handles.
    chrome.add(new BoxGeometry(0.02, 0.03, 0.2), STEEL, side * 1.262, 0.96, 0.65);
  }
  yield;
  // Bumper lip.
  for (let i = 0; i < 12; i++) {
    const x1 = mix(-1.08, 1.08, i / 12);
    const x2 = mix(-1.08, 1.08, (i + 1) / 12);
    solid.bar(
      v(x1, 0.39, onFront(x1, 0.42) + 0.01),
      v(x2, 0.39, onFront(x2, 0.42) + 0.01),
      0.03,
      BLACK,
    );
  }

  yield;
  // A marigold garland for the road.
  for (let i = 0; i <= 52; i++) {
    const x = mix(-1.0, 1.0, i / 52);
    const swag = Math.abs(Math.sin((i / 52) * Math.PI * 3));
    const y = 1.19 - 0.12 * swag;
    solid.add(
      new IcosahedronGeometry(0.034, 1),
      i % 5 < 3 ? 0xf28a0c : 0xffc21a,
      x,
      y,
      onFront(x, y) + 0.03,
    );
    if (i % 8 === 7) yield;
  }

  yield;
  // Air conditioner.
  solid.add(new RoundedBoxGeometry(1.75, 0.24, 2.0, 4, 0.09), 0xe6ddca, 0, 3.42, 2.7);
  for (const side of [-1, 1]) {
    solid.add(new CylinderGeometry(0.3, 0.3, 0.02, 24), 0x2a2c2e, side * 0.42, 3.545, 2.7);
    solid.add(new CylinderGeometry(0.07, 0.07, 0.03, 16), 0x8b8d8f, side * 0.42, 3.55, 2.7);
  }

  yield;
  // Roof rack.
  const [back, front] = [-4.75, 1.35];
  const railY = 3.62;
  for (const side of [-1, 1]) {
    for (const y of [3.46, railY])
      chrome.bar(v(side * 0.98, y, back), v(side * 0.98, y, front), 0.018, STEEL);
    for (let z = back; z <= front + 0.01; z += (front - back) / 7) {
      chrome.bar(v(side * 0.98, 3.24, z), v(side * 0.98, railY, z), 0.015, STEEL);
    }
  }
  for (const z of [back, front]) chrome.bar(v(-0.98, railY, z), v(0.98, railY, z), 0.018, STEEL);
  for (let z = back; z <= front; z += 0.5)
    chrome.bar(v(-0.98, 3.4, z), v(0.98, 3.4, z), 0.012, STEEL);

  yield;
  // Luggage, packed in rows.
  const next = random(8);
  const colours = [0x7a2f2a, 0x2f4a63, 0x5a4a2e, 0x34553d, 0x8a6a35, 0x3a3a40, 0x6b3a55, 0x9a8f7c];
  for (let z = -4.35; z < -0.4; z += 0.56) {
    let x = -0.84;
    while (x < 0.6) {
      const wide = mix(0.34, 0.66, next());
      const high = mix(0.2, 0.46, next());
      const color = colours[Math.floor(next() * colours.length)] ?? 0x3a3a40;
      const cx = Math.min(x + wide / 2, 0.84 - wide / 2);
      const turn = new Euler(0, (next() - 0.5) * 0.12, 0);
      if (next() < 0.22) {
        // Bedroll.
        solid.add(
          new CylinderGeometry(0.15, 0.15, wide, 14),
          color,
          cx,
          3.56,
          z,
          new Euler(0, 0, Math.PI / 2),
        );
      } else {
        solid.add(
          new RoundedBoxGeometry(wide, high, 0.48, 3, 0.045),
          color,
          cx,
          3.41 + high / 2,
          z,
          turn,
        );
        if (next() < 0.6) {
          for (const strap of [-0.25, 0.25]) {
            solid.add(
              new BoxGeometry(0.035, high + 0.012, 0.492),
              0x1a1512,
              cx + strap * wide,
              3.41 + high / 2,
              z,
              turn,
            );
          }
        }
      }
      x += wide + 0.02;
      yield;
    }
  }
  yield;
  // A tarpaulin over the front of the load, and the spare wheel.
  const tarp = new RoundedBoxGeometry(1.84, 0.46, 1.0, 10, 0.12);
  const p = tarp.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, z] = [p.getX(i), p.getZ(i)];
    if (p.getY(i) > 0)
      p.setY(i, p.getY(i) + 0.05 * Math.sin(x * 5.2 + z * 2) + 0.035 * Math.sin(z * 9));
  }
  tarp.computeVertexNormals();
  solid.add(tarp, 0x2b5f8f, 0, 3.62, 0.12);
  for (const z of [-0.18, 0.4]) {
    solid.add(new BoxGeometry(1.87, 0.03, 0.025), 0xd8c9a0, 0, 3.845, z);
  }
  solid.add(
    new TorusGeometry(0.33, 0.13, 10, 28),
    0x161617,
    0.35,
    3.54,
    0.98,
    new Euler(Math.PI / 2, 0, 0),
  );

  yield;
  // Ladder to the rack.
  for (const x of [0.62, 0.95]) chrome.bar(v(x, 1.0, -5.68), v(x, 3.55, -5.55), 0.016, STEEL);
  for (let y = 1.2; y < 3.4; y += 0.3)
    chrome.bar(v(0.62, y, -5.67), v(0.95, y, -5.67), 0.013, STEEL);
}

/** Tyre and steel rim. The outer face looks along +x. */
function wheelParts(): { rubber: Parts; metal: Parts } {
  const rubber = new Parts();
  const metal = new Parts();
  const onItsSide = new Euler(0, 0, -Math.PI / 2);
  const lathe = (outline: [number, number][]) =>
    new LatheGeometry(
      outline.map(([radius, across]) => new Vector2(radius, across)),
      40,
    );
  rubber.add(
    lathe([
      [0.3, -0.15],
      [0.42, -0.165],
      [0.48, -0.145],
      [WHEEL_RADIUS, -0.11],
      [WHEEL_RADIUS, -0.045],
      [0.488, -0.04],
      [0.488, -0.025],
      [WHEEL_RADIUS, -0.02],
      [WHEEL_RADIUS, 0.02],
      [0.488, 0.025],
      [0.488, 0.04],
      [WHEEL_RADIUS, 0.045],
      [WHEEL_RADIUS, 0.11],
      [0.48, 0.145],
      [0.42, 0.165],
      [0.3, 0.15],
    ]),
    0x1b1b1c,
    0,
    0,
    0,
    onItsSide,
  );
  metal.add(
    lathe([
      [0.31, -0.14],
      [0.315, 0.155],
      [0.295, 0.158],
      [0.28, 0.11],
      [0.27, 0.03],
      [0.2, 0.015],
      [0.155, 0.075],
      [0.145, 0.085],
      [0.1, 0.085],
      [0.095, 0.14],
      [0.08, 0.155],
      [0.001, 0.158],
    ]),
    0x94989b,
    0,
    0,
    0,
    onItsSide,
  );
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    rubber.add(
      new CylinderGeometry(0.031, 0.031, 0.012, 14),
      0x0a0a0a,
      0.026,
      Math.cos(a) * 0.233,
      Math.sin(a) * 0.233,
      onItsSide,
    );
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    metal.add(
      new CylinderGeometry(0.014, 0.014, 0.03, 6),
      0xd6d8da,
      0.098,
      Math.cos(a) * 0.124,
      Math.sin(a) * 0.124,
      onItsSide,
    );
  }
  return { rubber, metal };
}

type Bus = { object: Object3D; update(distance: number, dt: number): void };

/** Builds the bus. It yields between pieces of work, for those who cannot wait for all of it. */
function* build(): Generator<void, Bus> {
  const object = new Group();
  const lane = new Group();
  lane.position.x = LANE;
  object.add(lane);
  // The body rides on its springs; the wheels stay on the road.
  const body = new Group();
  lane.add(body);

  const add = (parent: Object3D, mesh: Mesh) => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  };
  const lacquer = ({ map, surface }: Paint, cut = false) =>
    inAir(
      new MeshPhysicalMaterial({
        map,
        roughnessMap: surface,
        metalnessMap: surface,
        roughness: 1,
        metalness: 1,
        clearcoat: 1,
        clearcoatRoughness: 0.03,
        // Tinted glass and lacquer both mirror the sky more than plain plastic does.
        ior: 1.85,
        alphaTest: cut ? 0.5 : 0,
      }),
      'lacquer',
    );
  const long = HALF_LENGTH * 2;
  const wide = HALF_WIDTH * 2;
  add(
    body,
    new Mesh(
      wall(-0.5, 1.5, (p) => (p.x + HALF_WIDTH) / wide),
      lacquer(paintFront()),
    ),
  );
  yield;
  add(
    body,
    new Mesh(
      wall(1.5, 3.5, (p) => (HALF_LENGTH - p.z) / long),
      lacquer(paintSide(false), true),
    ),
  );
  yield;
  add(
    body,
    new Mesh(
      wall(3.5, 5.5, (p) => (HALF_WIDTH - p.x) / wide),
      lacquer(paintBack()),
    ),
  );
  yield;
  add(
    body,
    new Mesh(
      wall(5.5, 7.5, (p) => (p.z + HALF_LENGTH) / long),
      lacquer(paintSide(true), true),
    ),
  );
  yield;
  add(
    body,
    new Mesh(roof(), inAir(new MeshStandardMaterial({ color: 0xd9cfb9, roughness: 0.6 }), 'plain')),
  );

  const solid = new Parts();
  const chrome = new Parts();
  const lamps = new Parts();
  yield;
  yield* fittings(solid, chrome, lamps);
  const plain = inAir(new MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }), 'plain');
  const shiny = inAir(
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.9 }),
    'plain',
  );
  add(body, solid.mesh(plain));
  yield;
  add(body, chrome.mesh(shiny));
  yield;
  add(
    body,
    lamps.mesh(
      inAir(
        new MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.1,
          metalness: 0.85,
          emissive: 0xfff0d0,
          emissiveIntensity: 0.16,
        }),
        'plain',
      ),
    ),
  );

  const gloom = new Mesh(
    new PlaneGeometry(4.0, 14).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({
      map: paintGloom(),
      transparent: true,
      depthWrite: false,
      opacity: 0.8,
    }),
  );
  gloom.position.y = 0.045;
  lane.add(gloom);

  const rubber = inAir(new MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), 'plain');
  const rim = inAir(
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.7 }),
    'plain',
  );
  yield;
  const parts = wheelParts();
  yield;
  const tyre = parts.rubber.mesh(rubber).geometry;
  const disc = parts.metal.mesh(rim).geometry;
  const wheels: Group[] = [];
  const steering: Group[] = [];
  for (const z of AXLES) {
    for (const side of [-1, 1]) {
      const pivot = new Group();
      pivot.position.set(side * 1.055, AXLE_HEIGHT + 0.02, z);
      const wheel = new Group();
      wheel.name = 'wheel';
      const face = new Group();
      if (side < 0) face.rotation.y = Math.PI;
      add(face, new Mesh(tyre, rubber));
      add(face, new Mesh(disc, rim));
      wheel.add(face);
      pivot.add(wheel);
      lane.add(pivot);
      wheels.push(wheel);
      if (z > 0) steering.push(pivot);
    }
  }

  const basis = new Matrix4();
  let time = 0;
  let roll = 0;
  return {
    object,
    update(distance, dt) {
      const { position, tangent } = roadPoint(distance);
      const left = new Vector3().crossVectors(UP, tangent).normalize();
      object.position.copy(position);
      object.quaternion.setFromRotationMatrix(
        basis.makeBasis(left, new Vector3().crossVectors(tangent, left), tangent),
      );
      for (const wheel of wheels) wheel.rotation.x = distance / WHEEL_RADIUS;

      // The front wheels steer by how much the road turns over the wheelbase.
      const ahead = roadPoint(distance + AXLES[0] - AXLES[1]).tangent;
      const turn = Math.asin(clamp(ahead.dot(left), -1, 1));
      for (const pivot of steering) pivot.rotation.y = turn;

      time += dt;
      const rough = Math.sin(distance * 0.9) * 0.6 + Math.sin(distance * 2.3 + 1) * 0.4;
      // The engine shakes a standing bus a little.
      body.position.y = rough * 0.012 + Math.sin(time * 42) * 0.0012;
      roll = mix(roll, turn * 0.16, 1 - Math.exp(-dt * 2));
      body.rotation.z = roll + Math.sin(distance * 0.37) * 0.004;
      body.rotation.x = Math.sin(distance * 0.61) * 0.0025;
    },
  };
}

export function createBus(): Bus {
  const steps = build();
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

export async function createBusInSteps(pause: Pause): Promise<Bus> {
  const steps = build();
  let step = steps.next();
  while (!step.done) {
    await pause();
    step = steps.next();
  }
  return step.value;
}

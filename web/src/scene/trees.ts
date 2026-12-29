/** Woods, bushes, grass and boulders. Close trees are models; far ones are pictures of them. */
import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  type DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  HalfFloatType,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  OrthographicCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  type Texture,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { inAir, leafLight } from './atmosphere';
import { mix, noise, random, smoothstep } from './noise';
import { acrossRoad, ROAD_LENGTH, roadHeight, roadPoint, roadRadius } from './road';
import { terrainHeight } from './terrain';
import { type Pause, painted } from './textures';
import { compileFor } from './warmup';

const UP = new Vector3(0, 1, 0);

/** One atlas for every plant: fir spray, leaf cluster, grass tuft, bark. Four squares in a row. */
function plantAtlas(): Texture {
  const size = 256;
  return painted(size * 4, size, (c) => {
    const next = random(12);
    // A clear edge in the leaves' own colour keeps dark halos away.
    c.fillStyle = 'rgba(52,70,34,0.004)';
    c.fillRect(0, 0, size * 4, size);
    c.lineCap = 'round';

    // Fir spray: grows from the left edge to the right.
    const needles = (x: number, y: number, angle: number, length: number) => {
      for (let t = 0; t < length; t += 2.2) {
        const px = x + Math.cos(angle) * t;
        const py = y + Math.sin(angle) * t;
        for (const side of [-1, 1]) {
          const a = angle + side * (0.75 + next() * 0.4);
          const reach = (9 + next() * 7) * (1 - (t / length) * 0.45);
          const shade = next();
          c.strokeStyle = `rgb(${52 + shade * 58},${72 + shade * 62},${42 + shade * 34})`;
          c.lineWidth = 1.7;
          c.beginPath();
          c.moveTo(px, py);
          c.lineTo(px + Math.cos(a) * reach, py + Math.sin(a) * reach);
          c.stroke();
        }
      }
    };
    for (let i = 0; i < 17; i++) {
      const t = i / 17;
      const x = 6 + t * 205;
      const length = (1 - t * 0.72) * 92;
      needles(x, 128, 0.72 + next() * 0.2, length);
      needles(x + 5, 128, -0.72 - next() * 0.2, length);
    }
    needles(4, 128, 0, 236);
    c.strokeStyle = '#4a3a28';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(0, 128);
    c.lineTo(190, 128);
    c.stroke();

    // Leaf cluster.
    for (let i = 0; i < 330; i++) {
      const angle = next() * Math.PI * 2;
      const far = Math.sqrt(next()) * 104;
      const x = size + 128 + Math.cos(angle) * far;
      const y = 128 + Math.sin(angle) * far;
      const shade = mix(0.15, 1, i / 330) * (0.6 + next() * 0.4);
      c.fillStyle = `rgb(${38 + shade * 78},${58 + shade * 78},${20 + shade * 26})`;
      c.beginPath();
      c.ellipse(x, y, 6 + next() * 7, 3.4 + next() * 2.6, next() * Math.PI, 0, Math.PI * 2);
      c.fill();
    }

    // Grass tuft: grows from the bottom edge.
    for (let i = 0; i < 95; i++) {
      const x = size * 2 + 128 + (next() - 0.5) * 130;
      const lean = (next() - 0.5) * 120 + (x - size * 2 - 128) * 0.5;
      const high = 70 + next() * 165;
      const shade = next();
      const straw = next() < 0.45;
      c.strokeStyle = straw
        ? `rgb(${128 + shade * 60},${114 + shade * 56},${74 + shade * 40})`
        : `rgb(${62 + shade * 52},${84 + shade * 54},${30 + shade * 22})`;
      c.lineWidth = 2.4;
      c.beginPath();
      c.moveTo(x, size);
      c.quadraticCurveTo(x + lean * 0.2, size - high * 0.65, x + lean, size - high);
      c.stroke();
    }

    // Bark.
    c.fillStyle = '#5a5046';
    c.fillRect(size * 3, 0, size, size);
    for (let i = 0; i < 500; i++) {
      const shade = 40 + next() * 80;
      c.fillStyle = `rgba(${shade + 18},${shade + 4},${shade - 10},0.5)`;
      c.fillRect(size * 3 + next() * size, next() * size, 3 + next() * 5, 14 + next() * 46);
    }
  });
}

/** Builds plants out of flat cards that share one atlas. */
class Plant {
  private position: number[] = [];
  private normal: number[] = [];
  private uv: number[] = [];
  private color: number[] = [];
  private index: number[] = [];

  /** A card from `from`, along `along`, `width` across. Its normals point away from `heart`. */
  card(
    from: Vector3,
    along: Vector3,
    across: Vector3,
    square: number,
    heart: Vector3,
    shade: number,
    droop = 0,
  ) {
    const parts = droop > 0 ? 2 : 1;
    const first = this.position.length / 3;
    for (let i = 0; i <= parts; i++) {
      const t = i / parts;
      for (const side of [-0.5, 0.5]) {
        const p = from.clone().addScaledVector(along, t).addScaledVector(across, side);
        p.y -= droop * t * t;
        const n = p.clone().sub(heart).normalize();
        this.position.push(p.x, p.y, p.z);
        this.normal.push(n.x, n.y, n.z);
        this.uv.push((square + 0.01 + t * 0.98) / 4, side + 0.5);
        const s = shade * mix(0.55, 1, t);
        this.color.push(s, s, s);
      }
    }
    for (let i = 0; i < parts; i++) {
      const a = first + i * 2;
      this.index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  }

  trunk(height: number, radius: number) {
    const trunk = new CylinderGeometry(radius * 0.08, radius, height, 6, 1, true);
    const first = this.position.length / 3;
    const p = trunk.getAttribute('position');
    const n = trunk.getAttribute('normal');
    const u = trunk.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      this.position.push(p.getX(i), p.getY(i) + height / 2, p.getZ(i));
      this.normal.push(n.getX(i), n.getY(i), n.getZ(i));
      this.uv.push((3.02 + u.getX(i) * 0.96) / 4, u.getY(i));
      this.color.push(0.8, 0.8, 0.8);
    }
    for (const i of trunk.index?.array ?? []) this.index.push(first + i);
    trunk.dispose();
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    geometry.setAttribute('color', new Float32BufferAttribute(this.color, 3));
    geometry.setIndex(this.index);
    return geometry;
  }
}

/** A deodar or fir: whorls of drooping sprays around a straight trunk. */
function conifer(seed: number, height: number, spread: number): BufferGeometry {
  const next = random(seed);
  const plant = new Plant();
  plant.trunk(height, height * 0.022);
  const levels = 24;
  for (let level = 0; level < levels; level++) {
    const t = level / (levels - 1);
    const y = height * mix(0.08, 0.99, t ** 0.95);
    const reach = spread * (1 - t) ** 0.72 * mix(0.78, 1.15, next()) + 0.75;
    const count = level > levels - 5 ? 4 : 6;
    const turn = next() * 6;
    for (let i = 0; i < count; i++) {
      const angle = turn + ((i + next() * 0.5) / count) * Math.PI * 2;
      const out = new Vector3(Math.cos(angle), 0, Math.sin(angle));
      const side = new Vector3(
        -out.z,
        (next() < 0.5 ? -1 : 1) * mix(0.15, 1.1, next()),
        out.x,
      ).normalize();
      const long = reach * mix(0.75, 1.1, next());
      const along = out.multiplyScalar(long).setY(long * mix(0.05, 0.45, t));
      plant.card(
        new Vector3(0, y, 0),
        along,
        side.multiplyScalar(long * 0.95 + 0.2),
        0,
        new Vector3(0, y - reach * 0.9, 0),
        mix(0.62, 1.12, t) * mix(0.8, 1.1, next()),
        long * mix(0.5, 0.28, t),
      );
    }
  }
  // Upright sprays close to the trunk, so that it shows only here and there.
  for (let i = 0; i < 26; i++) {
    const t = (i + 0.5) / 26;
    const angle = i * 2.4;
    const reach = spread * (1 - t) ** 0.72 * 0.62 + 0.4;
    const out = new Vector3(Math.cos(angle), 0, Math.sin(angle));
    plant.card(
      new Vector3(0, height * mix(0.1, 0.96, t), 0).addScaledVector(out, -reach * 0.35),
      out
        .clone()
        .multiplyScalar(reach * 1.35)
        .setY(reach * 0.25),
      new Vector3(0, reach * 1.25, 0),
      0,
      new Vector3(0, height * t - reach, 0),
      mix(0.42, 0.8, t),
      reach * 0.3,
    );
  }
  return plant.build();
}

/** A round tree or, without a trunk, a bush: leaf clusters over a few overlapping balls. */
function leafy(seed: number, height: number, spread: number, trunk: boolean): BufferGeometry {
  const next = random(seed);
  const plant = new Plant();
  if (trunk) plant.trunk(height * 0.7, height * 0.03);
  const balls = trunk ? 7 : 3;
  for (let b = 0; b < balls; b++) {
    const angle = (b / balls) * Math.PI * 2 + next();
    const off = b === 0 ? 0 : spread * 0.5;
    const heart = new Vector3(
      Math.cos(angle) * off,
      height * (trunk ? mix(0.48, 0.8, b === 0 ? 1 : next()) : 0.38),
      Math.sin(angle) * off,
    );
    const size = spread * mix(0.42, 0.6, next());
    const cards = trunk ? 17 : 13;
    for (let i = 0; i < cards; i++) {
      // Even points over a ball.
      const y = 1 - ((i + 0.5) / cards) * 1.7;
      const a = i * 2.4 + next();
      const flat = Math.sqrt(Math.max(0, 1 - y * y));
      const out = new Vector3(Math.cos(a) * flat, y, Math.sin(a) * flat);
      const middle = heart.clone().addScaledVector(out, size * 0.72);
      const side = new Vector3(next() - 0.5, next() - 0.5, next() - 0.5).cross(out).normalize();
      const along = side.clone().cross(out).normalize().addScaledVector(out, 0.35);
      const wide = size * mix(1.05, 1.5, next());
      plant.card(
        middle.addScaledVector(along, -wide / 2),
        along.multiplyScalar(wide),
        side.multiplyScalar(wide),
        1,
        heart.clone().setY(heart.y - size * 0.5),
        mix(0.72, 1.12, (y + 1) / 2) * mix(0.85, 1.1, next()),
      );
    }
  }
  return plant.build();
}

function tuft(): BufferGeometry {
  const planes = [0, 1.05, 2.1].map((turn) => {
    const plane = new PlaneGeometry(1.1, 0.75).translate(0, 0.36, 0).rotateY(turn);
    const uv = plane.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setX(i, (2.02 + uv.getX(i) * 0.96) / 4);
    const normal = plane.getAttribute('normal');
    for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, 1, 0);
    plane.setAttribute(
      'color',
      new Float32BufferAttribute([1, 1, 1, 1, 1, 1, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5], 3),
    );
    return plane;
  });
  const merged = mergeGeometries(planes);
  for (const plane of planes) plane.dispose();
  return merged;
}

function boulder(): BufferGeometry {
  const geometry = new IcosahedronGeometry(1, 2);
  const p = geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const v = new Vector3(p.getX(i), p.getY(i), p.getZ(i));
    // Flat faces, as if broken off a cliff.
    let size = 1;
    const next = random(5);
    for (let f = 0; f < 11; f++) {
      const face = new Vector3(next() - 0.5, next() - 0.5, next() - 0.5).normalize();
      size = Math.min(size, (0.66 + next() * 0.2) / Math.max(0.01, v.dot(face)));
    }
    size += (noise(v.x * 4 + 9, v.y * 4 + v.z * 3) - 0.5) * 0.1;
    p.setXYZ(i, v.x * size, v.y * size * 0.75, v.z * size);
  }
  geometry.computeVertexNormals();
  return geometry;
}

type Kind = { geometry: BufferGeometry; height: number; width: number };
type Placed = {
  across: number;
  kind: number;
  matrix: Matrix4;
  color: Color;
  at: Vector3;
  scale: number;
};

/** Photographs each kind of tree, side on, into one picture. */
async function photograph(
  renderer: WebGLRenderer,
  kinds: Kind[],
  atlas: Texture,
): Promise<WebGLRenderTarget> {
  const wide = 128;
  const high = 256;
  const target = new WebGLRenderTarget(wide * kinds.length, high, {
    type: HalfFloatType,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    samples: 4,
  });
  const scene = new Scene();
  const material = new MeshBasicMaterial({
    map: atlas,
    vertexColors: true,
    alphaTest: 0.4,
    side: DoubleSide,
  });
  const sample = new Mesh(kinds[0]?.geometry, material);
  scene.add(sample);
  await compileFor(renderer, scene);
  scene.remove(sample);
  const before = renderer.getClearColor(new Color());
  const alpha = renderer.getClearAlpha();
  renderer.setClearColor(0x141c0c, 0);
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.autoClear = false;
  kinds.forEach((kind, i) => {
    const camera = new OrthographicCamera(
      -kind.width / 2,
      kind.width / 2,
      kind.height,
      0,
      0.1,
      kind.width * 2 + 1,
    );
    camera.position.z = kind.width;
    const mesh = new Mesh(kind.geometry, material);
    scene.add(mesh);
    target.viewport.set(i * wide, 0, wide, high);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    scene.remove(mesh);
  });
  renderer.autoClear = true;
  renderer.setRenderTarget(null);
  renderer.setClearColor(before, alpha);
  material.dispose();
  return target;
}

/** Pictures always turn to the camera, and are lit as if round. */
function pictureMaterial(pictures: Texture, kinds: number) {
  return inAir(
    new MeshStandardMaterial({
      map: pictures,
      roughness: 1,
      alphaTest: 0.32,
      alphaToCoverage: true,
    }),
    'picture',
    (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec3 looks; // kind, width, height`,
        )
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
          vMapUv.x = (vMapUv.x + looks.x) / ${kinds.toFixed(1)};
          vec3 foot = instanceMatrix[3].xyz;
          vec3 toEye = normalize(vec3(cameraPosition.x - foot.x, 0.0, cameraPosition.z - foot.z));
          vec3 right = vec3(toEye.z, 0.0, -toEye.x);`,
        )
        .replace(
          '#include <beginnormal_vertex>',
          `vec3 objectNormal = normalize(right * position.x * 1.5 + toEye * 0.55 + vec3(0.0, 0.55, 0.0));`,
        )
        .replace(
          '#include <begin_vertex>',
          `vec3 transformed = right * position.x * looks.y + vec3(0.0, position.y * looks.z, 0.0);`,
        );
      leafLight(shader);
    },
  );
}

/** Which blocks of trees are close enough to be models. */
const MODEL_RANGE = 105;
/** Trees further than this from the road are always pictures, in metres. */
const MODEL_DEPTH = 50;
/** Trees within this of the road can throw a shadow on it. */
const SHADOW_DEPTH = 26;
const BLOCKS = 32;

export async function createPlants(
  renderer: WebGLRenderer,
  noiseMap: DataTexture,
  detail: Texture,
  low: boolean,
  pause: Pause,
) {
  const group = new Group();
  const next = random(2024);
  const atlas = plantAtlas();
  await pause();
  const kinds: Kind[] = [];
  for (const [grow, height, width] of [
    [() => conifer(3, 13, 3.3), 13.7, 7.6],
    [() => conifer(8, 10, 3.1), 10.7, 7.4],
    [() => conifer(21, 15.5, 3.0), 16.2, 7.0],
    [() => leafy(5, 8, 3.5, true), 8.6, 8.6],
    [() => leafy(6, 1.9, 1.5, false), 2, 3.4],
  ] as const) {
    kinds.push({ geometry: grow(), height, width });
    await pause();
  }
  const pictures = await photograph(renderer, kinds, atlas);
  const picture = pictureMaterial(pictures.texture, kinds.length);
  const leaves = inAir(
    new MeshStandardMaterial({
      map: atlas,
      vertexColors: true,
      alphaTest: 0.42,
      alphaToCoverage: true,
      side: DoubleSide,
      roughness: 1,
    }),
    'leaves',
    leafLight,
  );
  const stone = inAir(
    new MeshStandardMaterial({ color: 0x8b8176, roughness: 0.95, bumpMap: detail }),
    'stone',
  );

  const matrix = new Matrix4();
  const turn = new Quaternion();
  const place = (at: Vector3, scale: Vector3) =>
    matrix.compose(at, turn.setFromAxisAngle(UP, next() * Math.PI * 2), scale).clone();

  /** The same woods that the ground is painted with. */
  const pixels = noiseMap.image.data as Uint8Array;
  const side = noiseMap.image.width;
  const read = (x: number, z: number, size: number, channel: number) => {
    const u = Math.floor((x / size) * side) & (side - 1);
    const v = Math.floor((z / size) * side) & (side - 1);
    return (pixels[(v * side + u) * 4 + channel] as number) / 255;
  };
  const woodedAt = (x: number, z: number) =>
    smoothstep(0.44, 0.52, read(x, z, 1500, 0) * 0.55 + read(x, z, 210, 3) * 0.45);

  /** A tree at this spot, if one would grow there. */
  const grow = (x: number, z: number, density: number, near: boolean): Placed | undefined => {
    const angle = Math.atan2(z, x);
    const radius = Math.hypot(x, z);
    const across = acrossRoad(angle, radius);
    const y = terrainHeight(x, z);
    if (y < 12 || y > 560 + (noise(x / 180, z / 180) - 0.5) * 260) return;
    const steep = Math.hypot(terrainHeight(x + 3, z) - y, terrainHeight(x, z + 3) - y) / 3;
    if (steep > 1.15) return;
    const wood = near
      ? smoothstep(0.36, 0.66, noise(x / 130 + 40, z / 130) * 0.7 + noise(x / 31, z / 31) * 0.3)
      : woodedAt(x, z);
    if (next() > mix(near ? 0.12 : 0.05, 1, wood) * density) return;

    const lush = noise(x / 260 + 11, z / 260 + 5);
    let kind =
      next() < smoothstep(0.35, 0.7, lush) * (y < 260 ? 0.5 : 0.08) ? 3 : Math.floor(next() * 3);
    let scale = mix(0.62, 1.3, next() ** 1.4);
    if (near) {
      // The camera flies over the bank beside the road, so nothing tall may stand there.
      if (across < 0 && across > -19) kind = 4;
      const top = y + (kinds[kind] as Kind).height * scale;
      const wall = roadHeight(angle) + 1.2;
      // Trees below the rail must not hide the valley. A few do, for depth.
      if (across > 0 && across < 90 && top > wall && next() > 0.07) {
        if (y > wall - 6) kind = 4;
        else scale = Math.max(0.45, (wall - y) / (kinds[kind] as Kind).height);
      }
      if (next() < 0.2) kind = 4;
      if (kind === 4) scale = mix(0.5, 1.15, next());
    }
    const at = new Vector3(x, y - 0.25, z);
    const size = new Vector3(
      scale * mix(0.88, 1.15, next()),
      scale,
      scale * mix(0.88, 1.15, next()),
    );
    const color = new Color().setHSL(
      mix(0.16, 0.3, next()),
      0.18,
      mix(0.62, 0.95, next()) * (kind === 3 ? 0.88 : 0.95),
    );
    return { across: Math.abs(across), kind, matrix: place(at, size), color, at, scale };
  };

  const addPictures = (trees: Placed[]) => {
    const card = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
    const looks = new Float32Array(trees.length * 3);
    const mesh = new InstancedMesh(card, picture, trees.length);
    trees.forEach((tree, i) => {
      const kind = kinds[tree.kind] as Kind;
      looks.set([tree.kind, kind.width * tree.scale, kind.height * tree.scale], i * 3);
      mesh.setMatrixAt(i, matrix.makeTranslation(tree.at));
      mesh.setColorAt(i, tree.color);
    });
    card.setAttribute('looks', new InstancedBufferAttribute(looks, 3));
    mesh.computeBoundingSphere();
    if (mesh.boundingSphere) mesh.boundingSphere.radius += 20;
    group.add(mesh);
    return mesh;
  };
  const addModels = (geometry: BufferGeometry, material: MeshStandardMaterial, items: Placed[]) => {
    const mesh = new InstancedMesh(geometry, material, items.length);
    items.forEach((item, i) => {
      mesh.setMatrixAt(i, item.matrix);
      mesh.setColorAt(i, item.color);
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  // Along the road: blocks that switch between models and pictures.
  const grass = tuft();
  const rock = boulder();
  const blocks: { middle: Vector3; models: Object3D; picture: Object3D }[] = [];
  const tries = low ? 80 : 210;
  const tufts = low ? 80 : 520;
  for (let b = 0; b < BLOCKS; b++) {
    const spot = (from: number, to: number, side: number) => {
      const { position, tangent } = roadPoint(((b + next()) / BLOCKS) * ROAD_LENGTH);
      const flat = Math.hypot(tangent.x, tangent.z);
      const out = side * mix(from, to, next() ** 1.4);
      return [
        position.x + (tangent.z / flat) * out,
        position.z - (tangent.x / flat) * out,
      ] as const;
    };
    const trees: Placed[] = [];
    for (let i = 0; i < tries * 2; i++) {
      const [x, z] = spot(8.5, i % 2 ? 170 : 120, i % 2 ? 1 : -1);
      const tree = grow(x, z, 1, true);
      if (tree) trees.push(tree);
      if (i % 20 === 19) await pause();
    }
    const small = async (
      count: number,
      from: number,
      to: number,
      size: () => number,
      sink: number,
    ) => {
      const items: Placed[] = [];
      for (let i = 0; i < count; i++) {
        if (i % 40 === 39) await pause();
        const [x, z] = spot(from, to, next() < 0.6 ? -1 : 1);
        const scale = size();
        const at = new Vector3(x, terrainHeight(x, z) - sink * scale, z);
        const color = new Color().setHSL(mix(0.1, 0.2, next()), 0.2, mix(0.6, 0.95, next()));
        items.push({
          across: 0,
          kind: 0,
          at,
          scale,
          color,
          matrix: place(at, new Vector3(scale * mix(0.8, 1.3, next()), scale, scale)),
        });
      }
      return items;
    };

    const beside = trees.filter((tree) => tree.across < MODEL_DEPTH);
    addPictures(trees.filter((tree) => tree.across >= MODEL_DEPTH));
    const models = new Group();
    await pause();
    kinds.forEach((kind, k) => {
      const mine = beside.filter((tree) => tree.kind === k);
      const casting = mine.filter((tree) => tree.across < SHADOW_DEPTH);
      const others = mine.filter((tree) => tree.across >= SHADOW_DEPTH);
      if (casting.length > 0) models.add(addModels(kind.geometry, leaves, casting));
      if (others.length === 0) return;
      const quiet = addModels(kind.geometry, leaves, others);
      quiet.castShadow = false;
      models.add(quiet);
    });
    await pause();
    const lawn = addModels(
      grass,
      leaves,
      await small(tufts, 6.6, 34, () => mix(0.5, 1.35, next()), 0.05),
    );
    lawn.castShadow = false;
    models.add(lawn);
    await pause();
    models.add(
      addModels(
        rock,
        stone,
        await small(low ? 5 : 16, 7.6, 60, () => 0.18 + next() ** 4 * 1.9, 0.3),
      ),
    );
    group.add(models);
    blocks.push({
      middle: roadPoint(((b + 0.5) / BLOCKS) * ROAD_LENGTH).position,
      models,
      picture: addPictures(beside),
    });
    await pause();
  }

  // Woods across the valley and up the first ranges.
  const wedges = 12;
  const attempts = low ? 1500 : 9000;
  for (let w = 0; w < wedges; w++) {
    const trees: Placed[] = [];
    for (let i = 0; i < attempts; i++) {
      const angle = ((w + next()) / wedges) * Math.PI * 2;
      const radius = roadRadius(angle) + mix(150, 1700, next() ** 1.15);
      const tree = grow(Math.cos(angle) * radius, Math.sin(angle) * radius, 0.95, false);
      if (tree) trees.push(tree);
      if (i % 200 === 0) await pause();
    }
    addPictures(trees);
    await pause();
  }

  return {
    object: group,
    update(camera: Vector3) {
      for (const block of blocks) {
        const close = block.middle.distanceTo(camera) < MODEL_RANGE;
        block.models.visible = close;
        block.picture.visible = !close;
      }
    },
    /** Half the trees, for a device that turned out to be slow. */
    thin() {
      group.traverse((item) => {
        if (item instanceof InstancedMesh) item.count = Math.ceil(item.count / 2);
      });
    },
    dispose() {
      pictures.dispose();
      for (const kind of kinds) kind.geometry.dispose();
    },
  };
}

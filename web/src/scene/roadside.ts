/** Tarmac with its markings, the crash barrier, kerb and milestones. */
import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  type Texture,
  Vector3,
} from 'three';
import { inAir } from './atmosphere';
import { ROAD_LENGTH, roadPoint, towardsValley } from './road';
import { type Pause, painted } from './textures';

type Point = readonly [across: number, up: number];

/** Pulls an outline along the whole loop. uv is metres across and metres along. */
function pulled(outline: readonly Point[], step: number, from = 0, to = ROAD_LENGTH) {
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const steps = Math.round((to - from) / step);
  const width = outline.length;
  for (let i = 0; i <= steps; i++) {
    const s = from + (i / steps) * (to - from);
    const { position: p, tangent } = roadPoint(s);
    const out = towardsValley(tangent);
    outline.forEach(([across, up], j) => {
      position.push(p.x + out.x * across, p.y + up, p.z + out.z * across);
      uv.push(across, s);
      if (i < steps && j < width - 1) {
        const a = i * width + j;
        index.push(a, a + width, a + 1, a + 1, a + width, a + width + 1);
      }
    });
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function tarmac(noise: Texture, detail: Texture) {
  return inAir(new MeshStandardMaterial({ roughness: 0.92 }), 'tarmac', (shader) => {
    Object.assign(shader.uniforms, { tNoise: { value: noise }, tDetail: { value: detail } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRoad;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D tNoise;
        uniform sampler2D tDetail;
        varying vec2 vRoad;
        float stripe(float at, float middle, float halfWidth) {
          float soft = fwidth(at) * 0.7 + 0.008;
          return 1.0 - smoothstep(halfWidth - soft, halfWidth + soft, abs(at - middle));
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `
        float grit = texture2D(tDetail, vRoad / 1.9).b;
        float gritFar = texture2D(tDetail, vRoad / 9.0).b;
        vec4 stains = texture2D(tNoise, vRoad / vec2(13.0, 46.0));
        vec4 blots = texture2D(tNoise, vRoad / 11.0);
        vec3 road = vec3(0.085, 0.084, 0.086) * mix(0.62, 1.38, grit * 0.55 + gritFar * 0.45);
        road *= mix(0.78, 1.22, stains.r);
        // Tyres polish two tracks in each lane; oil drips between them.
        float lane = abs(abs(vRoad.x) - 1.85);
        road *= 1.0 + 0.20 * exp(-pow((lane - 0.92) * 3.4, 2.0));
        road *= 1.0 - 0.16 * exp(-pow(lane * 3.2, 2.0)) * blots.r;
        // Repairs and cracks.
        float repair = smoothstep(0.70, 0.78, texture2D(tNoise, vRoad / vec2(24.0, 61.0) + 0.3).a);
        road = mix(road, vec3(0.040, 0.040, 0.043) * mix(0.75, 1.3, grit), repair * 0.5);
        float crack = smoothstep(0.965, 0.995, texture2D(tNoise, vRoad / vec2(17.0, 29.0)).g) * step(blots.a, 0.55);
        road *= 1.0 - 0.4 * crack;

        float worn = smoothstep(0.16, 0.42, grit * 0.45 + blots.b * 0.45 + stains.a * 0.25);
        float dash = smoothstep(0.0, 0.06, mod(vRoad.y, 7.5)) * (1.0 - smoothstep(3.0, 3.06, mod(vRoad.y, 7.5)));
        float paint = max(stripe(abs(vRoad.x), 3.85, 0.065), stripe(vRoad.x, 0.0, 0.065) * dash);
        road = mix(road, vec3(0.66, 0.65, 0.60) * mix(0.8, 1.0, grit), paint * worn * 0.94);

        // The edge breaks up into gravel, then grass.
        float edge = abs(vRoad.x) + (blots.r - 0.5) * 0.55 + (grit - 0.5) * 0.2;
        float pebbles = texture2D(tDetail, vRoad / 1.5).a;
        vec3 gravel = mix(vec3(0.10, 0.088, 0.072), vec3(0.34, 0.30, 0.25), pebbles);
        road = mix(road, gravel, smoothstep(4.45, 4.62, edge));
        diffuseColor.rgb = mix(road, mix(vec3(0.10, 0.085, 0.036), vec3(0.25, 0.215, 0.095), gritFar), smoothstep(5.2, 5.75, edge));`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = mix(0.95, 0.72, max(paint * worn, 0.5 * exp(-pow((lane - 0.92) * 3.4, 2.0))));`,
      );
  });
}

/** An Indian milestone: yellow cap, white face, black letters. */
function milestone(): Texture {
  return painted(256, 256, (c) => {
    c.fillStyle = '#e9e5da';
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#e2a712';
    c.fillRect(0, 0, 256, 92);
    c.fillStyle = '#1b1b1b';
    c.textAlign = 'center';
    c.font = 'bold 44px sans-serif';
    c.fillText('NH 505', 128, 66);
    c.fillText('MANALI', 128, 150);
    c.font = 'bold 60px sans-serif';
    c.fillText('24', 128, 216);
  });
}

export async function createRoadside(
  noise: Texture,
  detail: Texture,
  pause: Pause,
): Promise<Group> {
  const group = new Group();
  const add = (mesh: Mesh, casts = true) => {
    mesh.castShadow = casts;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  const surface = pulled(
    [
      [-6.3, -0.75],
      [-5.4, -0.16],
      [-4.6, -0.03],
      [-2.3, 0.02],
      [0, 0.05],
      [2.3, 0.02],
      [4.6, -0.03],
      [5.6, -0.12],
      [6.4, -0.75],
    ],
    1.5,
  );
  add(new Mesh(surface, tarmac(noise, detail)), false);

  await pause();

  // Barrier: a pressed steel W between posts, facing the road.
  const beam: Point[] = [
    [5.13, 0.44],
    [5.03, 0.49],
    [5.03, 0.55],
    [5.12, 0.6],
    [5.12, 0.63],
    [5.03, 0.68],
    [5.03, 0.74],
    [5.13, 0.79],
  ];
  const steel = inAir(
    new MeshStandardMaterial({ color: 0xb4b8ba, roughness: 0.42, metalness: 0.75, side: 2 }),
    'steel',
  );
  add(new Mesh(pulled(beam, 1.5), steel));
  await pause();

  const place = async (
    geometry: BufferGeometry,
    material: MeshStandardMaterial,
    gap: number,
    across: number,
    up: number,
  ) => {
    const count = Math.floor(ROAD_LENGTH / gap);
    const mesh = new InstancedMesh(geometry, material, count);
    const ahead = new Vector3(0, 0, 1);
    const turn = new Quaternion();
    const one = new Vector3(1, 1, 1);
    for (let i = 0; i < count; i++) {
      const { position, tangent } = roadPoint((i / count) * ROAD_LENGTH);
      position.addScaledVector(towardsValley(tangent), across);
      position.y += up;
      turn.setFromUnitVectors(ahead, tangent.setY(0).normalize());
      mesh.setMatrixAt(i, new Matrix4().compose(position, turn, one));
    }
    add(mesh);
    await pause();
  };
  await place(new BoxGeometry(0.09, 1.3, 0.14), steel, 3, 5.2, 0.15);
  await place(
    new BoxGeometry(0.02, 0.09, 0.07),
    inAir(
      new MeshStandardMaterial({ color: 0xff7a18, emissive: 0x6a2400, roughness: 0.3 }),
      'plain',
    ),
    6,
    5.0,
    0.615,
  );

  // Hill side: a low concrete kerb and drain.
  const concrete = inAir(new MeshStandardMaterial({ color: 0x8d8778, roughness: 0.95 }), 'plain');
  add(
    new Mesh(
      pulled(
        [
          [-6.05, -0.5],
          [-6.05, 0.24],
          // Twice, for a sharp edge.
          [-6.05, 0.24],
          [-5.75, 0.24],
          [-5.75, 0.24],
          [-5.7, -0.35],
        ],
        1.5,
      ),
      concrete,
    ),
  );

  await pause();

  // Milestones.
  const face = inAir(new MeshStandardMaterial({ map: milestone(), roughness: 0.8 }), 'plain');
  const top = new CylinderGeometry(0.24, 0.24, 0.14, 20, 1, false, 0, Math.PI).rotateX(Math.PI / 2);
  await place(new BoxGeometry(0.48, 0.62, 0.14), face, 190, -6.7, 0.35);
  await place(
    top.rotateZ(Math.PI / 2),
    inAir(new MeshStandardMaterial({ color: 0xe2a712, roughness: 0.8 }), 'plain'),
    190,
    -6.7,
    0.66,
  );
  return group;
}

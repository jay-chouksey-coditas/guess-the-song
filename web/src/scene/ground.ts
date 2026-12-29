/** The land as a mesh: rings that follow the road, finest beside it, with rock, grass and snow. */
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  RingGeometry,
  type Texture,
} from 'three';
import { inAir, SUN } from './atmosphere';
import { clamp, smoothstep } from './noise';
import { roadRadius } from './road';
import { LAND_RADIUS, terrainHeight, WATER_LEVEL } from './terrain';
import type { Pause } from './textures';

const SECTORS = 16;

/** Distances from the road's middle, inwards and outwards, for each ring of vertices. */
function ringOffsets(low: boolean): number[] {
  const inward: number[] = [];
  const outward: number[] = [];
  const grow = low ? 1.075 : 1.045;
  let step = low ? 1.6 : 0.9;
  for (let at = 6.1; at < 300; at += step, step = Math.min(step * grow, low ? 11 : 6))
    inward.push(-at);
  step = low ? 1.6 : 0.9;
  for (let at = 6.1; at < LAND_RADIUS - 370; at += step) {
    outward.push(at);
    step = Math.max(Math.min(step * grow, low ? 11 : 6), at * (low ? 0.024 : 0.0125));
  }
  // The last ring closes the hilltop.
  return [-1000, ...inward.reverse(), -3, 3, ...outward];
}

/** How much sun and open sky each vertex gets, from the ridges around it. */
async function createLightProbe(pause: Pause) {
  const size = 420;
  const cell = (LAND_RADIUS * 2) / size;
  const grid = new Float32Array(size * size);
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      grid[row * size + col] = terrainHeight(
        (col + 0.5) * cell - LAND_RADIUS,
        (row + 0.5) * cell - LAND_RADIUS,
      );
    }
    if (row % 4 === 0) await pause();
  }
  const heightAt = (x: number, z: number) => {
    const u = clamp((x + LAND_RADIUS) / cell - 0.5, 0, size - 1.001);
    const v = clamp((z + LAND_RADIUS) / cell - 0.5, 0, size - 1.001);
    const c = Math.floor(u);
    const r = Math.floor(v);
    const fu = u - c;
    const fv = v - r;
    const i = r * size + c;
    return (
      ((grid[i] as number) * (1 - fu) + (grid[i + 1] as number) * fu) * (1 - fv) +
      ((grid[i + size] as number) * (1 - fu) + (grid[i + size + 1] as number) * fu) * fv
    );
  };
  return (x: number, y: number, z: number): [sun: number, sky: number] => {
    let sun = 1;
    for (let far = 60; far < 3200 && sun > 0; far *= 1.32) {
      const clear = y + 6 + SUN.y * far - heightAt(x + SUN.x * far, z + SUN.z * far);
      sun = Math.min(sun, smoothstep(-0.05, 0.05, clear / far));
    }
    let around = 0;
    for (const reach of [70, 260]) {
      around += Math.max(0, heightAt(x + reach, z) - y) / reach;
      around += Math.max(0, heightAt(x - reach, z) - y) / reach;
      around += Math.max(0, heightAt(x, z + reach) - y) / reach;
      around += Math.max(0, heightAt(x, z - reach) - y) / reach;
    }
    return [sun, clamp(1 - around * 0.17, 0.35, 1)];
  };
}

function groundMaterial(noise: Texture, relief: Texture, detail: Texture) {
  const uniforms = {
    tNoise: { value: noise },
    tRelief: { value: relief },
    tDetail: { value: detail },
    uTime: { value: 0 },
  };
  const material = inAir(new MeshStandardMaterial({ roughness: 1 }), 'ground', (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec2 light;
        varying vec2 vLight;
        varying vec3 vWorld;
        varying vec3 vUpright;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vLight = light;
        vWorld = position;
        vUpright = normal;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D tNoise;
        uniform sampler2D tDetail;
        uniform sampler2D tRelief;
        uniform float uTime;
        varying vec2 vLight;
        varying vec3 vWorld;
        varying vec3 vUpright;`,
      )
      .replace(
        '#include <map_fragment>',
        `
        vec3 up = normalize(vUpright);
        float away = length(vViewPosition);
        float near = 1.0 - smoothstep(40.0, 220.0, away);
        float steep = 1.0 - up.y;

        vec4 broad = texture2D(tNoise, vWorld.xz / 1500.0);
        vec4 patches = texture2D(tNoise, vWorld.xz / 210.0);

        // Rock, seen from the side so that cliffs are not smeared. Ravines run down the slope, so
        // the pattern is stretched that way. x: height, yz: its slope, w: ridges.
        bool sideways = abs(up.x) > abs(up.z);
        vec2 face = sideways ? vWorld.zy : vWorld.xy;
        vec4 gullies = texture2D(tRelief, face / vec2(420.0, 900.0));
        vec4 ribs = texture2D(tRelief, face / vec2(95.0, 170.0) + broad.a * 0.6);
        vec4 ledges = texture2D(tRelief, face / vec2(23.0, 37.0));
        float rockFar = gullies.x * 0.45 + (1.0 - ribs.w) * 0.3 + ribs.x * 0.25;
        float rockNear = texture2D(tDetail, face / 5.5).r;
        float rockHeight = rockFar * 0.5 + ledges.x * 0.32 + rockNear * 0.18;
        vec3 rock = mix(vec3(0.105, 0.092, 0.080), vec3(0.34, 0.295, 0.240), rockHeight);
        float bands = 0.5 + 0.5 * sin(vWorld.y * 0.035 + broad.r * 9.0 + gullies.x * 5.0);
        rock *= mix(vec3(0.82, 0.84, 0.88), vec3(1.14, 1.03, 0.90), bands);

        // Meadow, dry grass and woodland.
        vec4 turf = texture2D(tDetail, vWorld.xz / 23.0);
        float grassFar = turf.g;
        float grassNear = texture2D(tDetail, vWorld.xz / 1.7).g;
        float blades = mix(grassFar, grassNear, near * 0.75);
        vec3 meadow = mix(vec3(0.045, 0.072, 0.018), vec3(0.155, 0.185, 0.058), blades);
        vec3 dry = mix(vec3(0.12, 0.095, 0.042), vec3(0.31, 0.25, 0.115), blades);
        vec3 grass = mix(meadow, dry, smoothstep(0.42, 0.78, patches.r * 0.6 + broad.a * 0.45));
        vec4 canopy = texture2D(tRelief, vWorld.xz / 74.0);
        float crowns = canopy.x;
        float wooded = smoothstep(0.44, 0.52, broad.r * 0.55 + patches.a * 0.45)
          * (1.0 - smoothstep(430.0, 620.0, vWorld.y + (patches.r - 0.5) * 240.0))
          * smoothstep(90.0, 420.0, away) * smoothstep(12.0, 30.0, vWorld.y);
        vec3 woods = mix(vec3(0.012, 0.022, 0.008), vec3(0.062, 0.086, 0.028), crowns);
        grass = mix(grass, woods, wooded);
        float alpine = smoothstep(480.0, 900.0, vWorld.y + (patches.r - 0.5) * 260.0);
        grass = mix(grass, mix(vec3(0.10, 0.092, 0.058), vec3(0.23, 0.205, 0.14), blades), alpine);

        float bare = smoothstep(0.16, 0.34, steep + (rockHeight - 0.5) * 0.24 + (patches.b - 0.5) * 0.10
          + alpine * 0.10 - wooded * 0.10);
        vec3 land = mix(grass, rock, bare);

        // Stones and sand by the river.
        float shore = 1.0 - smoothstep(${WATER_LEVEL.toFixed(1)}, ${(WATER_LEVEL + 7).toFixed(1)}, vWorld.y + patches.b * 4.0);
        land = mix(land, mix(vec3(0.16, 0.145, 0.12), vec3(0.40, 0.37, 0.32), turf.a), shore);

        // Snow lies on ledges and thins out down the slope.
        float snowAt = vWorld.y + (patches.r - 0.5) * 330.0 + (rockFar - 0.5) * 300.0 + (ledges.x - 0.5) * 160.0;
        float snow = smoothstep(860.0, 1010.0, snowAt)
          * (1.0 - smoothstep(0.42, 0.60, steep + (rockHeight - 0.5) * 0.35 - smoothstep(1100.0, 1700.0, vWorld.y) * 0.16));
        land = mix(land, vec3(0.80, 0.84, 0.91), snow);

        // Gravel spilling off the verge is painted by the road itself; here only fine shade.
        diffuseColor.rgb = land * mix(0.86, 1.08, patches.b);

        vec2 rockTilt = gullies.yz * vec2(34.0 / 420.0, 34.0 / 900.0) + ribs.yz * vec2(13.0 / 95.0, 13.0 / 170.0)
          + ledges.yz * vec2(2.6 / 23.0, 2.6 / 37.0);
        vec3 rockBump = sideways ? vec3(0.0, rockTilt.y, rockTilt.x) : vec3(rockTilt, 0.0);
        vec2 leafTilt = canopy.yz * mix(1.2, 9.0, wooded) / 74.0;
        vec3 bump = mix(vec3(leafTilt.x, 0.0, leafTilt.y), rockBump * mix(1.0, 0.55, snow), max(bare, snow));`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 tilt = normalize(up - bump + up * dot(bump, up));
        normal = normalize((viewMatrix * vec4(tilt, 0.0)).xyz);`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float cloudShade = smoothstep(0.50, 0.66, texture2D(tNoise, vWorld.xz / 5200.0 + uTime * vec2(0.0011, 0.0006)).r);
        reflectedLight.directDiffuse *= vLight.x * (1.0 - 0.62 * cloudShade * smoothstep(250.0, 700.0, away));
        reflectedLight.directSpecular *= 0.0;
        reflectedLight.indirectSpecular *= 0.0;
        reflectedLight.indirectDiffuse *= vLight.y * 0.74;`,
      );
  });
  return { material, uniforms };
}

export async function createGround(
  noise: Texture,
  relief: Texture,
  detail: Texture,
  low: boolean,
  pause: Pause,
) {
  const group = new Group();
  const offsets = ringOffsets(low);
  const rings = offsets.length;
  const turns = low ? 512 : 1024;
  const perSector = turns / SECTORS;
  const probe = await createLightProbe(pause);

  // One extra turn on both sides gives smooth normals across the seams.
  const at = new Float32Array((turns + 2) * rings * 3);
  for (let t = 0; t < turns + 2; t++) {
    const angle = ((t - 1) / turns) * Math.PI * 2;
    const radius = roadRadius(angle);
    for (let r = 0; r < rings; r++) {
      const out = Math.max(1, radius + (offsets[r] as number));
      const x = out * Math.cos(angle);
      const z = out * Math.sin(angle);
      const i = (t * rings + r) * 3;
      at[i] = x;
      at[i + 1] = terrainHeight(x, z);
      at[i + 2] = z;
    }
    if (t % 4 === 0) await pause();
  }

  const corners: number[] = [];
  for (let t = 0; t < perSector; t++) {
    for (let r = 0; r < rings - 1; r++) {
      const a = t * rings + r;
      corners.push(a, a + rings, a + 1, a + 1, a + rings, a + rings + 1);
    }
  }
  const index = new BufferAttribute(new Uint32Array(corners), 1);
  const { material, uniforms } = groundMaterial(noise, relief, detail);

  for (let sector = 0; sector < SECTORS; sector++) {
    const count = (perSector + 1) * rings;
    const position = new Float32Array(count * 3);
    const normal = new Float32Array(count * 3);
    const light = new Float32Array(count * 2);
    for (let t = 0; t <= perSector; t++) {
      // The last sector's far edge is the first sector's near edge.
      const turn = 1 + ((sector * perSector + t) % turns);
      for (let r = 0; r < rings; r++) {
        const from = turn * rings + r;
        const to = t * rings + r;
        const p = (vertex: number, axis: number) => at[vertex * 3 + axis] as number;
        const inner = from - (r > 0 ? 1 : 0);
        const outer = from + (r < rings - 1 ? 1 : 0);
        const ax = p(from + rings, 0) - p(from - rings, 0);
        const ay = p(from + rings, 1) - p(from - rings, 1);
        const az = p(from + rings, 2) - p(from - rings, 2);
        const bx = p(outer, 0) - p(inner, 0);
        const by = p(outer, 1) - p(inner, 1);
        const bz = p(outer, 2) - p(inner, 2);
        const nx = ay * bz - az * by;
        const ny = az * bx - ax * bz;
        const nz = ax * by - ay * bx;
        const size = Math.hypot(nx, ny, nz) || 1;
        position.set([p(from, 0), p(from, 1), p(from, 2)], to * 3);
        normal.set([nx / size, ny / size, nz / size], to * 3);
        light.set(probe(p(from, 0), p(from, 1), p(from, 2)), to * 2);
      }
      if (t % 4 === 0) await pause();
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('normal', new BufferAttribute(normal, 3));
    geometry.setAttribute('light', new BufferAttribute(light, 2));
    geometry.setIndex(index);
    const mesh = new Mesh(geometry, material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const water = new Mesh(
    new RingGeometry(600, 1500, 96, 1).rotateX(-Math.PI / 2),
    inAir(new MeshStandardMaterial({ color: 0x1c3b40, roughness: 0.12, metalness: 0.1 }), 'water'),
  );
  water.position.y = WATER_LEVEL;
  group.add(water);

  return {
    object: group,
    /** Moves the cloud shadows. */
    update(time: number) {
      uniforms.uTime.value = time;
    },
  };
}

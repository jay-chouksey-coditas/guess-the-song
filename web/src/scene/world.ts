/** Draws the drive: builds the scene, follows the bus and watches the frame rate. */
import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  InstancedMesh,
  type Material,
  Mesh,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  Texture,
  Vector3,
  WebGLRenderer,
} from 'three';
import { createSky, SUN } from './atmosphere';
import { type Box, frameBus } from './framing';
import { createGround } from './ground';
import { clamp, mix } from './noise';
import { chooseQuality } from './quality';
import { roadPoint, towardsValley } from './road';
import { createRoadside } from './roadside';
import { terrainHeight } from './terrain';
import { createDetailTexture, createNoiseTexture, createReliefTexture } from './textures';
import { createPlants } from './trees';

/** Metres per second. */
const CRUISE = 13;
/** The left lane, on the valley side. */
export const LANE = 1.95;
const WARM_UP_FRAMES = 40;
const MEASURED_FRAMES = 90;

export type World = { setMode(mode: 'drive' | 'idle'): void; dispose(): void };

/** The card over the scene. The side panel on the reveal does not count: it sits beside the TV. */
function cardBox(): Box | null {
  let box: Box | null = null;
  for (const card of document.querySelectorAll('.app .card:not(.side)')) {
    const { left, right, top, bottom } = card.getBoundingClientRect();
    box = box
      ? {
          left: Math.min(box.left, left),
          right: Math.max(box.right, right),
          top: Math.min(box.top, top),
          bottom: Math.max(box.bottom, bottom),
        }
      : { left, right, top, bottom };
  }
  return box;
}

export async function createWorld(options: {
  canvas: HTMLCanvasElement;
  low: boolean;
  still: boolean;
  signal: AbortSignal;
  onLost: () => void;
}): Promise<World> {
  const { canvas, still, signal } = options;
  let low = options.low;
  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = !low;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const extra: { dispose(): void }[] = [];
  let frame = 0;
  let stopped = false;

  function dispose() {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    canvas.removeEventListener('webglcontextlost', lost);
    const textures = new Set<Texture>();
    const materials = new Set<Material>();
    scene.traverse((item) => {
      if (item instanceof InstancedMesh) item.dispose();
      if (item instanceof DirectionalLight) item.dispose();
      if (!(item instanceof Mesh)) return;
      item.geometry.dispose();
      for (const material of [item.material].flat()) materials.add(material);
    });
    for (const material of materials) {
      for (const value of Object.values(material))
        if (value instanceof Texture) textures.add(value);
      material.dispose();
    }
    for (const texture of textures) texture.dispose();
    for (const item of extra) item.dispose();
    renderer.dispose();
  }
  function lost(event: Event) {
    event.preventDefault();
    dispose();
    options.onLost();
  }
  canvas.addEventListener('webglcontextlost', lost);

  // Timers are slowed down in background tabs; messages are not.
  const channel = new MessageChannel();
  let sliceEnd = performance.now() + 12;
  const pause = async () => {
    if (signal.aborted || stopped) throw new DOMException('The scene was closed', 'AbortError');
    if (performance.now() < sliceEnd) return;
    await new Promise((done) => {
      channel.port1.onmessage = done;
      channel.port2.postMessage(0);
    });
    sliceEnd = performance.now() + 12;
  };

  try {
    const noise = await createNoiseTexture(pause);
    const detail = await createDetailTexture(pause);
    const relief = createReliefTexture(noise);
    extra.push(noise, detail, relief);

    const surroundings = new Scene();
    const reflected = createSky(noise, true);
    surroundings.add(reflected.mesh);
    const mapper = new PMREMGenerator(renderer);
    const environment = mapper.fromScene(surroundings, 0, 0.1, 10);
    mapper.dispose();
    reflected.mesh.geometry.dispose();
    reflected.material.dispose();
    scene.environment = environment.texture;
    scene.environmentIntensity = 0.62;
    extra.push(environment);

    const sky = createSky(noise);
    scene.add(sky.mesh);
    const sun = new DirectionalLight(new Color(1, 0.84, 0.64), 5.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const reach = 34;
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 220;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.05;
    scene.add(sun, sun.target);

    const ground = await createGround(noise, relief, detail, low, pause);
    scene.add(ground.object);
    scene.add(createRoadside(noise, detail));
    await pause();
    const plants = await createPlants(renderer, noise, detail, low, pause);
    scene.add(plants.object);
    extra.push(plants);

    const camera = new PerspectiveCamera(40, 1, 0.5, 12000);
    let distance = 40;
    let speed = 0;
    let cruising = false;
    let time = 0;
    let card = cardBox();
    let sinceCard = 0;
    const view = { width: 0, height: 0 };
    let ratio = 0;
    let sharp = true;
    let shot: ReturnType<typeof frameBus> | undefined;

    const fitCanvas = () => {
      const wanted = Math.min(devicePixelRatio, sharp && !low ? 1.5 : 1);
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width === view.width && height === view.height && wanted === ratio) return;
      Object.assign(view, { width, height });
      ratio = wanted;
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
    };

    const right = new Vector3();
    const up = new Vector3();
    const follow = (dt: number) => {
      const visible = { width: view.width, height: Math.min(view.height, innerHeight) };
      const wanted = frameBus(visible, card);
      const ease = shot ? 1 - Math.exp(-dt * 2.6) : 1;
      shot ??= wanted;
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        shot[key] = mix(shot[key], wanted[key], ease);
      }

      const { position, tangent } = roadPoint(distance);
      const out = towardsValley(tangent);
      const bus = position.clone().addScaledVector(out, LANE);
      bus.y += 1.7;

      // Lens and distance that give the bus its width on screen, without too wide a lens.
      const busMetres = 9.6;
      const lens = Math.max((shot.width * 18.5) / busMetres, visible.width * 0.62);
      const away = (busMetres * lens) / shot.width;
      const aside = Math.min(away * 0.64, 15);
      const ahead = Math.sqrt(away * away - aside * aside);
      const sway = still ? 0 : Math.sin(time * 0.11) * 0.12;
      camera.position
        .copy(bus)
        .addScaledVector(tangent, ahead * (1 + sway))
        .addScaledVector(out, -aside);
      // High enough to put the skyline in the upper part of the screen.
      const skyline = visible.height * 0.4;
      camera.position.y = Math.max(
        bus.y + clamp(((shot.y - skyline) * away) / lens, 1.2, away * 0.75),
        terrainHeight(camera.position.x, camera.position.z) + 2.4,
      );

      camera.fov = (2 * Math.atan(view.height / 2 / lens) * 180) / Math.PI;
      camera.aspect = view.width / view.height;
      const pitch = 0.07;
      camera.lookAt(
        bus.x,
        camera.position.y -
          Math.hypot(bus.x - camera.position.x, bus.z - camera.position.z) * pitch,
        bus.z,
      );
      camera.updateMatrixWorld();
      // Slide the picture, as a shift lens does, so the bus lands exactly in its place.
      const seen = bus.clone().applyMatrix4(camera.matrixWorldInverse);
      const x = view.width / 2 + (seen.x / -seen.z) * lens;
      const y = view.height / 2 - (seen.y / -seen.z) * lens;
      camera.setViewOffset(
        view.width,
        view.height,
        x - shot.x,
        y - shot.y,
        view.width,
        view.height,
      );

      // The shadow map follows the bus in whole texels, or its edges would crawl.
      const texel = (reach * 2) / sun.shadow.mapSize.x;
      right.crossVectors(new Vector3(0, 1, 0), SUN).normalize();
      up.crossVectors(SUN, right);
      const a = Math.round(bus.dot(right) / texel) * texel;
      const b = Math.round(bus.dot(up) / texel) * texel;
      const c = Math.round(bus.dot(SUN));
      sun.target.position
        .copy(right)
        .multiplyScalar(a)
        .addScaledVector(up, b)
        .addScaledVector(SUN, c);
      sun.position.copy(sun.target.position).addScaledVector(SUN, 110);
    };

    const slowDown = () => {
      low = true;
      renderer.shadowMap.enabled = false;
      sun.castShadow = false;
      plants.thin();
    };

    let last = performance.now();
    let counted = -WARM_UP_FRAMES;
    let total = 0;
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const elapsed = now - last;
      last = now;
      // A long gap is a hidden tab, not a slow device.
      if (elapsed < 900 && !document.hidden) {
        counted++;
        if (counted > 0) total += elapsed;
        if (counted === MEASURED_FRAMES) {
          const quality = chooseQuality({
            webgl: true,
            avgFrameMs: total / counted,
            mobile: low,
          });
          if (sharp && ratio > 1 && total / counted > 22) sharp = false;
          else if (quality === 'low' && !low) slowDown();
          counted = 0;
          total = 0;
        }
      }
      const dt = Math.min(elapsed / 1000, 0.1);
      sinceCard += dt;
      if (sinceCard > 0.15) {
        card = cardBox();
        sinceCard = 0;
      }
      if (!still) {
        time += dt;
        speed += ((cruising ? CRUISE : 0) - speed) * (1 - Math.exp(-dt * (cruising ? 0.7 : 1.1)));
        distance += speed * dt;
      }
      fitCanvas();
      follow(dt);
      sky.material.uniforms.uTime = { value: time };
      ground.update(time);
      plants.update(camera.position);
      renderer.render(scene, camera);
    };
    fitCanvas();
    follow(0);
    await renderer.compileAsync(scene, camera);
    await pause();
    draw(performance.now());
    return {
      setMode(mode) {
        cruising = mode === 'drive';
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}

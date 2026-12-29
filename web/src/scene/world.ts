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
import { createBusInSteps } from './bus';
import { type Box, frameBus, type Shot, sameBoxes } from './framing';
import { createGround } from './ground';
import { clamp, mix } from './noise';
import { createFrameWatch, createPacer, frameInterval } from './pacing';
import { LANE, roadPoint, towardsValley } from './road';
import { createRoadside } from './roadside';
import { terrainHeight } from './terrain';
import { createDetailTexture, createNoiseTexture, createReliefTexture } from './textures';
import { createPlants } from './trees';
import { cardIdle, compileFor, warmUp } from './warmup';

/** Metres per second. */
const CRUISE = 13;
/** How often to look where the cards are, in milliseconds. */
const LOOK_EVERY = 150;

export type World = { setMode(mode: 'drive' | 'idle'): void; dispose(): void };

/** The cards that lie over the scene. */
const cardBoxes = (): Box[] =>
  Array.from(document.querySelectorAll('.app .card'), (card) => card.getBoundingClientRect());

export async function createWorld(options: {
  canvas: HTMLCanvasElement;
  low: boolean;
  still: boolean;
  signal: AbortSignal;
  /** The device is too slow for the full scene. */
  onSlow: () => void;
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
  // Timers are slowed down in background tabs; messages are not.
  const channel = new MessageChannel();
  let wake: (() => void) | undefined;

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
    // Browsers keep few contexts alive, and are slow to notice that one is no longer used.
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
    wake?.();
    channel.port1.close();
    channel.port2.close();
  }
  function lost(event: Event) {
    event.preventDefault();
    dispose();
    options.onLost();
  }
  canvas.addEventListener('webglcontextlost', lost);

  const checkOpen = () => {
    if (signal.aborted || stopped) throw new DOMException('The scene was closed', 'AbortError');
  };
  let sliceEnd = performance.now() + 12;
  const pause = async () => {
    checkOpen();
    if (performance.now() < sliceEnd) return;
    await new Promise<void>((done) => {
      wake = done;
      channel.port1.onmessage = () => done();
      channel.port2.postMessage(0);
    });
    checkOpen();
    sliceEnd = performance.now() + 12;
  };

  try {
    const noise = await createNoiseTexture(pause);
    const detail = await createDetailTexture(pause);
    const relief = await createReliefTexture(noise, pause);
    extra.push(noise, detail, relief);

    const surroundings = new Scene();
    const reflected = createSky(noise, true);
    surroundings.add(reflected.mesh);
    await pause();
    await compileFor(renderer, surroundings);
    await cardIdle(renderer, pause);
    const mapper = new PMREMGenerator(renderer);
    const environment = mapper.fromScene(surroundings, 0, 0.1, 10);
    mapper.dispose();
    reflected.mesh.geometry.dispose();
    reflected.material.dispose();
    scene.environment = environment.texture;
    scene.environmentIntensity = 0.85;
    extra.push(environment);
    await pause();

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
    scene.add(await createRoadside(noise, detail, pause));
    await pause();
    const plants = await createPlants(renderer, noise, detail, low, pause);
    scene.add(plants.object);
    extra.push(plants);

    await pause();
    const bus = await createBusInSteps(pause);
    scene.add(bus.object);
    await pause();

    const camera = new PerspectiveCamera(40, 1, 0.5, 12000);
    let distance = 40;
    let speed = 0;
    let cruising = false;
    let time = 0;
    let cards = cardBoxes();
    let looked = 0;
    let screen = 0;
    const view = { width: 0, height: 0 };
    let ratio = 0;
    let sharp = true;
    let shot: Shot | undefined;
    let wanted: Shot | undefined;
    /** Travels with the bus, so that the camera rests when the bus does. */
    let swing = 0;

    const fitCanvas = () => {
      const sharpness = Math.min(devicePixelRatio, sharp && !low ? 1.5 : 1);
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width === view.width && height === view.height && sharpness === ratio) return false;
      Object.assign(view, { width, height });
      ratio = sharpness;
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      return true;
    };

    const right = new Vector3();
    const up = new Vector3();
    const corner = new Vector3();
    const follow = (dt: number) => {
      const visible = { width: view.width, height: Math.min(view.height, innerHeight) };
      wanted ??= frameBus(visible, cards);
      const ease = shot && !still ? 1 - Math.exp(-dt * 2.6) : 1;
      shot ??= { ...wanted };
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        shot[key] = mix(shot[key], wanted[key], ease);
      }

      const { position, tangent } = roadPoint(distance);
      const out = towardsValley(tangent);
      const middle = position.clone().addScaledVector(out, LANE);
      middle.y += 1.7;

      // Distance that gives the bus about its width on screen, without too wide a lens.
      const busMetres = 9.6;
      const lens = Math.max((shot.width * 18.5) / busMetres, visible.width * 0.62);
      const away = (busMetres * lens) / shot.width;
      const aside = Math.min(away * 0.64, 15);
      const ahead = Math.sqrt(away * away - aside * aside);
      const sway = Math.sin(swing * 0.11) * 0.12;
      camera.position
        .copy(middle)
        .addScaledVector(tangent, ahead * (1 + sway))
        .addScaledVector(out, -aside);
      // High enough to put the skyline in the upper part of the screen.
      const skyline = visible.height * 0.4;
      camera.position.y = Math.max(
        middle.y + clamp(((shot.y - skyline) * away) / lens, 1.2, away * 0.75),
        terrainHeight(camera.position.x, camera.position.z) + 2.4,
      );

      const pitch = 0.07;
      camera.lookAt(
        middle.x,
        camera.position.y -
          Math.hypot(middle.x - camera.position.x, middle.z - camera.position.z) * pitch,
        middle.z,
      );
      camera.updateMatrixWorld();

      // The box around the bus as this camera sees it, for a lens one pixel long.
      let [left, top, end, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const side of [-1.6, 1.6]) {
        for (const high of [-1.65, 2.1]) {
          for (const along of [-5.7, 5.8]) {
            corner.copy(middle).addScaledVector(out, side).addScaledVector(tangent, along);
            corner.y += high;
            corner.applyMatrix4(camera.matrixWorldInverse);
            left = Math.min(left, corner.x / -corner.z);
            end = Math.max(end, corner.x / -corner.z);
            top = Math.min(top, corner.y / corner.z);
            bottom = Math.max(bottom, corner.y / corner.z);
          }
        }
      }
      const zoom = Math.min(shot.width / (end - left), shot.height / (bottom - top));
      camera.fov = (2 * Math.atan(view.height / 2 / zoom) * 180) / Math.PI;
      camera.aspect = view.width / view.height;
      // Slide the picture, as a shift lens does, so that box lands exactly in its place.
      camera.setViewOffset(
        view.width,
        view.height,
        view.width / 2 + ((left + end) / 2) * zoom - shot.x,
        view.height / 2 + ((top + bottom) / 2) * zoom - shot.y,
        view.width,
        view.height,
      );

      // The shadow map follows the bus in whole texels, or its edges would crawl.
      const texel = (reach * 2) / sun.shadow.mapSize.x;
      right.crossVectors(new Vector3(0, 1, 0), SUN).normalize();
      up.crossVectors(SUN, right);
      const a = Math.round(middle.dot(right) / texel) * texel;
      const b = Math.round(middle.dot(up) / texel) * texel;
      const c = Math.round(middle.dot(SUN));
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

    /** Whether the bus is where it should be on the screen, to the half pixel. */
    const inPlace = () => {
      const [from, to] = [shot, wanted];
      if (!from || !to) return false;
      return (['x', 'y', 'width', 'height'] as const).every((k) => Math.abs(from[k] - to[k]) < 0.5);
    };

    const pacer = createPacer();
    const watch = createFrameWatch();
    // A device is judged as soon as the scene is up, before a game starts if there is time.
    let judged = low || still;
    const judge = () => {
      const ms = pacer.frameMs();
      const verdict = ms === undefined || low ? undefined : watch.add(ms);
      if (verdict === 'fine') judged = true;
      if (verdict !== 'slow') return;
      if (sharp && ratio > 1) {
        sharp = false;
        return;
      }
      slowDown();
      judged = true;
      options.onSlow();
    };

    let last = performance.now();
    const draw = (now: number) => {
      const dt = clamp((now - last) / 1000, 0, 0.15);
      last = now;
      if (!still) {
        time += dt;
        speed += ((cruising ? CRUISE : 0) - speed) * (1 - Math.exp(-dt * (cruising ? 0.7 : 1.1)));
        if (!cruising && speed < 0.02) speed = 0;
        distance += speed * dt;
        swing += (speed / CRUISE) * dt;
      }
      bus.update(distance, still ? 0 : dt);
      follow(dt);
      sky.uTime.value = time;
      ground.update(time);
      plants.update(camera.position);
      renderer.render(scene, camera);
    };
    const tick = (now: number) => {
      if (stopped) return;
      frame = requestAnimationFrame(tick);
      let changed = fitCanvas();
      if (changed || screen !== innerHeight) wanted = undefined;
      screen = innerHeight;
      if (now - looked > LOOK_EVERY) {
        looked = now;
        const found = cardBoxes();
        if (!sameBoxes(found, cards)) wanted = undefined;
        cards = found;
      }
      // With motion unwelcome, the bus is simply put where it belongs.
      if (still && !wanted) changed = true;
      const moving = cruising || speed > 0 || !judged || !inPlace();
      if (!pacer.due(now, frameInterval({ still, moving, changed }))) return;
      judge();
      draw(now);
    };

    fitCanvas();
    bus.update(distance, 0);
    follow(0);
    plants.update(camera.position);
    await warmUp(renderer, scene, camera, pause);
    checkOpen();
    draw(performance.now());
    frame = requestAnimationFrame(tick);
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

/** Gets work to the graphics card without holding up the page. */
import {
  type Camera,
  CubeTexture,
  Frustum,
  HalfFloatType,
  type Material,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  type Scene,
  Texture,
  Vector2,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import type { Pause } from './textures';

/** Resolves when the graphics card has caught up. Asking it anything before that blocks the page. */
export async function cardIdle(renderer: WebGLRenderer, pause: Pause) {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) return;
  gl.flush();
  // Hidden, nobody notices a blocked page, and timers run once a second.
  while (!document.hidden && gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED) {
    await new Promise((done) => setTimeout(done, 4));
    await pause();
  }
  gl.deleteSync(fence);
}

/** Readies the programs of a scene that is about to be drawn into a texture. */
export async function compileFor(renderer: WebGLRenderer, scene: Scene) {
  // Programs differ between the screen and a target, so one has to be in place.
  const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType });
  renderer.setRenderTarget(target);
  const ready = renderer.compileAsync(scene, new PerspectiveCamera());
  renderer.setRenderTarget(null);
  await ready;
  target.dispose();
}

/**
 * Hands the scene to the graphics card in pieces, out of sight. All at once, the first frame would
 * hold up the page for half a second or more.
 */
export async function warmUp(renderer: WebGLRenderer, scene: Scene, camera: Camera, pause: Pause) {
  const meshes: Mesh[] = [];
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  // Only what the first frame shows. The rest is handed over as the bus gets to it.
  scene.updateMatrixWorld();
  const view = new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
  scene.traverseVisible((item) => {
    if (item instanceof Mesh && (!item.frustumCulled || view.intersectsObject(item)))
      meshes.push(item);
  });
  for (const mesh of meshes) {
    const material = mesh.material as Material;
    if (materials.has(material)) continue;
    materials.add(material);
    for (const value of Object.values(material))
      if (value instanceof Texture && !(value instanceof CubeTexture)) textures.add(value);
    renderer.compile(mesh, camera, scene);
    await pause();
  }
  await renderer.compileAsync(scene, camera);
  for (const texture of textures) {
    if (texture.isRenderTargetTexture) continue;
    renderer.initTexture(texture);
    await cardIdle(renderer, pause);
  }
  // The pictures are thrown away, so they are small.
  const size = renderer.getSize(new Vector2());
  renderer.setSize(size.x / 8, size.y / 8, false);
  for (const mesh of meshes) mesh.visible = false;
  for (const mesh of meshes) {
    mesh.visible = true;
    renderer.render(scene, camera);
    mesh.visible = false;
    await cardIdle(renderer, pause);
  }
  for (const mesh of meshes) mesh.visible = true;
  renderer.setSize(size.x, size.y, false);
}

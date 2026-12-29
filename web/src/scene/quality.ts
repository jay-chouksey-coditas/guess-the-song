/** How much scenery a device gets. Nothing here loads Three.js. */
export type Quality = 'high' | 'low' | 'none';

export function chooseQuality(input: {
  webgl: boolean;
  avgFrameMs: number;
  mobile: boolean;
}): Quality {
  if (!input.webgl) return 'none';
  return input.mobile || input.avgFrameMs > 33 ? 'low' : 'high';
}

export function hasWebGL(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  // Browsers allow only a few live contexts, so this one is given back.
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return gl !== null;
}

export const isMobile = () => matchMedia('(pointer: coarse)').matches || innerWidth < 768;

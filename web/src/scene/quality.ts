/** How much scenery a device gets. Nothing here loads Three.js. */
import { SLOW_FRAME } from './pacing';

export type Quality = 'high' | 'low' | 'none';

export function chooseQuality(input: {
  webgl: boolean;
  avgFrameMs: number;
  mobile: boolean;
  knownSlow?: boolean;
}): Quality {
  if (!input.webgl) return 'none';
  const slow = input.knownSlow || input.avgFrameMs > SLOW_FRAME;
  return input.mobile || slow ? 'low' : 'high';
}

export function hasWebGL(): boolean {
  // Without a graphics card the scene would only heat the processor.
  const gl = document
    .createElement('canvas')
    .getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  // Browsers allow only a few live contexts, so this one is given back.
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return gl !== null;
}

const KEY = 'scene-quality';

/** Whether an earlier visit found this device slow. */
export function wasSlow(): boolean {
  try {
    return localStorage.getItem(KEY) === 'low';
  } catch {
    return false;
  }
}

/** Has later visits start with less scenery, rather than drop some during a game. */
export function rememberSlow(): void {
  try {
    localStorage.setItem(KEY, 'low');
  } catch {
    // Storage is blocked. The next visit measures again.
  }
}

export const isMobile = () => matchMedia('(pointer: coarse)').matches || innerWidth < 768;

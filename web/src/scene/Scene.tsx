/** The scenery behind the screens. A painted sky stands in until, or unless, the 3D scene is up. */
import { useEffect, useRef, useState } from 'react';
import { chooseQuality, hasWebGL, isMobile, rememberSlow, wasSlow } from './quality';
import type { World } from './world';

type Props = { mode: 'drive' | 'idle' };

export function Scene({ mode }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const world = useRef<World>(null);
  const wanted = useRef(mode);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    wanted.current = mode;
    world.current?.setMode(mode);
  }, [mode]);

  useEffect(() => {
    const quality = chooseQuality({
      webgl: hasWebGL(),
      avgFrameMs: 0,
      mobile: isMobile(),
      knownSlow: wasSlow(),
    });
    const box = holder.current;
    if (quality === 'none' || !box) return;
    // A canvas whose context was given up cannot get another, so each run has its own.
    const canvas = box.appendChild(document.createElement('canvas'));
    const closing = new AbortController();
    import('./world')
      .then(({ createWorld }) => {
        if (closing.signal.aborted) return;
        return createWorld({
          canvas,
          low: quality === 'low',
          still: matchMedia('(prefers-reduced-motion: reduce)').matches,
          signal: closing.signal,
          onSlow: rememberSlow,
          onLost: () => setShown(false),
        });
      })
      .then((made) => {
        if (!made) return;
        if (closing.signal.aborted) return made.dispose();
        world.current = made;
        made.setMode(wanted.current);
        setShown(true);
      })
      .catch((error) => {
        // The game works without scenery.
        if (!closing.signal.aborted) console.warn('The 3D scene did not start', error);
      });
    return () => {
      closing.abort();
      world.current?.dispose();
      world.current = null;
      canvas.remove();
    };
  }, []);

  return <div ref={holder} className={shown ? 'scene shown' : 'scene'} aria-hidden="true" />;
}

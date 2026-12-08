import { useEffect, useRef, type RefObject } from 'react';
import type { Glass, Look } from './liquid-glass.js';

/** Puts the skill's liquid-glass tile on a hero (prism or dome); mark its photo, scrims and text with data-glass-layer.
 *  `marked` is what the marked text says: when it changes the glass redraws. */
export function useHeroGlass(ref: RefObject<HTMLElement | null>, look: Look, marked?: unknown) {
  const glass = useRef<Glass | undefined>(undefined);
  useEffect(() => {
    let gone = false;
    import('./liquid-glass.js') // sets window.LiquidGlass
      .then(() => (gone || !ref.current ? undefined : window.LiquidGlass.attach(ref.current, { look })))
      // a dome melts strokes under 11 % of the tile into a flat block (narrow screens, thin type): prism keeps the spectacle
      .then(async (g) => { if (g && !gone && look === 'dome' && g.tile.stroke < 0.11) await g.setLook('prism'); return g; })
      .then((g) => { if (g && gone) g.destroy(); else glass.current = g; })
      .catch((err) => console.error('liquid-glass', err));
    return () => { gone = true; glass.current?.destroy(); glass.current = undefined; };
  }, [ref, look]);
  useEffect(() => { glass.current?.refresh().catch(() => {}); }, [marked]);
}

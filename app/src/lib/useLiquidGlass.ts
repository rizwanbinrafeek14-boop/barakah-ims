import { useEffect, type RefObject } from 'react';
import { createLiquidGlass } from './liquid-glass.js';

// Brand glow: pale navy/gold/lilac by day, deep navy with warm gold by night.
const LIGHT = { base: '#e9eef7', blobs: ['#f4cf95', '#b7d0f4', '#d2c8f3'] };
const DARK = { base: '#081022', blobs: ['#7a4f10', '#1d3d73', '#3a2a6e'] };
const theme = () => (document.documentElement.classList.contains('dark') ? { colors: DARK, tame: 0.7 } : { colors: LIGHT, tame: 0.15 });

/** Mounts real refracting glass on `ref` (its [data-glass] children), follows the light/dark theme, cleans up on unmount. */
export function useLiquidGlass(ref: RefObject<HTMLElement | null>, opts: { fixed?: boolean; image?: string; enabled?: boolean } = {}) {
  const { fixed, image, enabled = true } = opts;
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    let glass: ReturnType<typeof createLiquidGlass>;
    try { glass = createLiquidGlass(el, { fixed, image, ...theme() }); }
    catch (e) { console.error('liquid-glass', e); return; } // a shader the GPU refuses: the page keeps its own surfaces
    const mo = new MutationObserver(() => glass.set(theme()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => { mo.disconnect(); glass.destroy(); };
  }, [ref, fixed, image, enabled]);
}

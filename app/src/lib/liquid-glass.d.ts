export interface LiquidGlassOptions {
  /** Width of the curved rim, CSS px. Default 38. */
  rimWidth?: number;
  /** How hard the rim bends the background. Default 1.4. */
  bend?: number;
  /** Rainbow fringe strength. Default 0.22. */
  dispersion?: number;
  /** Magnification in the middle. Default 1.06. */
  zoom?: number;
  /** Edge highlight strength. Default 0.9. */
  highlight?: number;
  /** How much bright spots inside the glass are dimmed, for light text. Default 0.7; lower it on pale pages with dark text. */
  tame?: number;
  /** Animated glow colours (hex). */
  colors?: { base?: string; blobs?: string[] };
  /** Background image URL, scaled to cover. The glow shows while it loads or if it fails. */
  image?: string | null;
  /** Canvas covers the viewport (position: fixed): for a whole-page background. */
  fixed?: boolean;
  /** Which elements become glass. Default '[data-glass]'. */
  selector?: string;
}

export interface LiquidGlass {
  set(options: LiquidGlassOptions): void;
  /** Re-read the glass elements, their radii and tints. */
  refresh(): void;
  destroy(): void;
}

export function createLiquidGlass(area: HTMLElement, options?: LiquidGlassOptions): LiquidGlass;

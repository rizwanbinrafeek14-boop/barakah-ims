/** Theoretical steel weights. Dimensions in mm, results in kg per metre. */

type Dim = { key: string; label: string };
interface Shape {
  key: string;
  label: string;
  /** Measured shapes: the dimensions to ask for, and the cross-section in mm² (0 or less = impossible dimensions). */
  dims?: Dim[];
  area?(d: Record<string, number>): number;
  /** Standard sections: size → kg/m in carbon steel, from the section tables. */
  sizes?: Record<string, number>;
}

const W = { key: 'w', label: 'Width (mm)' };
const H = { key: 'h', label: 'Height (mm)' };
const T = { key: 't', label: 'Thickness (mm)' };
const OD = { key: 'od', label: 'Outside diameter (mm)' };
const WALL = { key: 't', label: 'Wall thickness (mm)' };

const tube = ({ od, t }: Record<string, number>) => (2 * t < od ? Math.PI * t * (od - t) : 0);
// 2.86 allows for the rounded corners: between hot-finished (EN 10210) and cold-formed (EN 10219) sections, about ±1 %.
const box = (w: number, h: number, t: number) => (2 * t < Math.min(w, h) ? 2 * t * (w + h - 2.86 * t) : 0);
const angle = (a: number, b: number, t: number) => (t < Math.min(a, b) ? t * (a + b - t) : 0);

export const SHAPES: Shape[] = [
  { key: 'plate', label: 'Steel sheets and plates', dims: [W, T], area: ({ w, t }) => w * t },
  { key: 'pipe', label: 'Seamless steel pipes - circular', dims: [OD, WALL], area: tube },
  { key: 'chs', label: 'Hollow structural sections - circular', dims: [OD, WALL], area: tube },
  { key: 'shs', label: 'Hollow structural sections - square', dims: [{ key: 'w', label: 'Side (mm)' }, WALL], area: ({ w, t }) => box(w, w, t) },
  { key: 'rhs', label: 'Hollow structural sections - rectangular', dims: [H, W, WALL], area: ({ w, h, t }) => box(w, h, t) },
  { key: 'round', label: 'Round steel bars', dims: [{ key: 'd', label: 'Diameter (mm)' }], area: ({ d }) => (Math.PI * d * d) / 4 },
  { key: 'square', label: 'Square steel bars', dims: [{ key: 'w', label: 'Side (mm)' }], area: ({ w }) => w * w },
  { key: 'flat', label: 'Flat bars', dims: [W, T], area: ({ w, t }) => w * t },
  { key: 'angle', label: 'Equal angles', dims: [{ key: 'a', label: 'Leg (mm)' }, T], area: ({ a, t }) => angle(a, a, t) },
  { key: 'unequal', label: 'Unequal angles', dims: [{ key: 'a', label: 'Long leg (mm)' }, { key: 'b', label: 'Short leg (mm)' }, T], area: ({ a, b, t }) => angle(a, b, t) },
  { key: 'gost', label: 'Channels - GOST', sizes: { 5: 4.84, 6.5: 5.9, 8: 7.05, 10: 8.59, 12: 10.4, 14: 12.3, 16: 14.2, 18: 16.3, 20: 18.4, 22: 21, 24: 24, 27: 27.7, 30: 31.8, 33: 36.5, 36: 41.9, 40: 48.3 } },
  { key: 'upn', label: 'Channels - UPN', sizes: { 50: 5.59, 65: 7.09, 80: 8.64, 100: 10.6, 120: 13.4, 140: 16, 160: 18.8, 180: 22, 200: 25.3, 220: 29.4, 240: 33.2, 260: 37.9, 280: 41.8, 300: 46.2, 320: 59.5, 350: 60.6, 380: 63.1, 400: 71.8 } },
  { key: 'ipn', label: 'Beams - IPN', sizes: { 80: 5.94, 100: 8.34, 120: 11.1, 140: 14.3, 160: 17.9, 180: 21.9, 200: 26.2, 220: 31.1, 240: 36.2, 260: 41.9, 280: 47.9, 300: 54.2, 320: 61, 340: 68, 360: 76.1, 380: 84, 400: 92.4, 450: 115, 500: 141, 550: 166, 600: 199 } },
  { key: 'ipe', label: 'Beams - IPE', sizes: { 80: 6, 100: 8.1, 120: 10.4, 140: 12.9, 160: 15.8, 180: 18.8, 200: 22.4, 220: 26.2, 240: 30.7, 270: 36.1, 300: 42.2, 330: 49.1, 360: 57.1, 400: 66.3, 450: 77.6, 500: 90.7, 550: 106, 600: 122 } },
  { key: 'hea', label: 'Beams - HEA (IPBL)', sizes: { 100: 16.7, 120: 19.9, 140: 24.7, 160: 30.4, 180: 35.5, 200: 42.3, 220: 50.5, 240: 60.3, 260: 68.2, 280: 76.4, 300: 88.3, 320: 97.6, 340: 105, 360: 112, 400: 125, 450: 140, 500: 155, 550: 166, 600: 178, 650: 190, 700: 204, 800: 224, 900: 252, 1000: 272 } },
  { key: 'heb', label: 'Beams - HEB (IPB)', sizes: { 100: 20.4, 120: 26.7, 140: 33.7, 160: 42.6, 180: 51.2, 200: 61.3, 220: 71.5, 240: 83.2, 260: 93, 280: 103, 300: 117, 320: 127, 340: 134, 360: 142, 400: 155, 450: 171, 500: 187, 550: 199, 600: 212, 650: 225, 700: 241, 800: 262, 900: 291, 1000: 314 } },
];

/** kg/m³ */
export const DENSITIES = { 'Carbon steel': 7850, 'Stainless steel 304': 7930, 'Stainless steel 316': 7980 };

/** ASME B36.10 pipe: nominal size → outside diameter, then wall for SCH 40, 80 and 160 (mm). */
export const PIPE_SCHEDULES = ['40', '80', '160'];
export const PIPES: Record<string, [od: number, ...walls: number[]]> = {
  '1/2"': [21.3, 2.77, 3.73, 4.78], '3/4"': [26.7, 2.87, 3.91, 5.56], '1"': [33.4, 3.38, 4.55, 6.35],
  '1-1/4"': [42.2, 3.56, 4.85, 6.35], '1-1/2"': [48.3, 3.68, 5.08, 7.14], '2"': [60.3, 3.91, 5.54, 8.74],
  '2-1/2"': [73, 5.16, 7.01, 9.53], '3"': [88.9, 5.49, 7.62, 11.13], '4"': [114.3, 6.02, 8.56, 13.49],
  '5"': [141.3, 6.55, 9.53, 15.88], '6"': [168.3, 7.11, 10.97, 18.26], '8"': [219.1, 8.18, 12.7, 23.01],
  '10"': [273, 9.27, 15.09, 28.58], '12"': [323.8, 10.31, 17.48, 33.32], '14"': [355.6, 11.13, 19.05, 35.71],
  '16"': [406.4, 12.7, 21.44, 40.49], '18"': [457, 14.27, 23.83, 45.24], '20"': [508, 15.09, 26.19, 50.01],
  '24"': [610, 17.48, 30.96, 59.54],
};

/** kg/m, or null while a dimension is missing or impossible (wall thicker than the pipe). */
export function kgPerMetre(shape: Shape, dims: Record<string, number>, size: string, density: number): number | null {
  if (shape.sizes) return shape.sizes[size] ? (shape.sizes[size] * density) / 7850 : null;
  if (!shape.dims!.every((d) => dims[d.key] > 0)) return null;
  const kg = (shape.area!(dims) * density) / 1e6;
  return kg > 0 && Number.isFinite(kg) ? kg : null;
}

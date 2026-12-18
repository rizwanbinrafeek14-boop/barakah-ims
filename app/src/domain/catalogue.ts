// Ported verbatim from the v1 app's index.html (removed from the repo; see git history before Dec 2026): CATALOGUE_*, SUBTYPES, normalizeCat, CAT_MATRIX_*.
export const MATERIALS = ['SS', 'CS', 'GI', 'BMI', 'Brass', 'Bronze', 'Copper', 'PVC', 'CPVC', 'PPR', 'HDPE'];

/** The materials admins added in Settings (saved as a JSON list), after the built-in ones, no repeats. */
/** A brand admins keep in Settings → Catalogue: its logo, and the materials it is offered for (none ticked = every material). */
export interface Brand { name: string; logo: string | null; materials: string[] }
export function parseBrands(raw: string | undefined): Brand[] {
  let v: unknown = [];
  try { v = JSON.parse(raw || '[]'); } catch { /* a broken value adds nothing */ }
  return (Array.isArray(v) ? v : []).filter((b) => typeof b?.name === 'string' && b.name.trim())
    .map((b) => ({ name: b.name.trim(), logo: typeof b.logo === 'string' ? b.logo : null, materials: Array.isArray(b.materials) ? b.materials.filter((m: unknown) => typeof m === 'string') : [] }));
}
/** The brands offered for a material, by name. */
export const brandsFor = (brands: Brand[], material: string) =>
  brands.filter((b) => !b.materials.length || b.materials.some((m) => m.toLowerCase() === material.trim().toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));

export function parseMaterials(raw: string | undefined): string[] {
  let extra: unknown = [];
  try { extra = JSON.parse(raw || '[]'); } catch { /* a broken value adds nothing */ }
  const out = [...MATERIALS];
  for (const m of Array.isArray(extra) ? extra : []) if (typeof m === 'string' && m.trim() && !out.some((x) => x.toLowerCase() === m.trim().toLowerCase())) out.push(m.trim());
  return out;
}

export const CATEGORIES = [
  'Valves', 'Pipes & Tubes', 'Fittings', 'Forged Steel Fittings', 'Flanges',
  'Rods / Bars / Beams', 'Electrical', 'Safety Equipment', 'Instruments',
  'Hardware & Tools', 'Clamps', 'Fasteners', 'Gaskets', 'Other',
];

export const UNITS = ['PCS', 'MTR', 'KG', 'SET', 'BOX', 'ROLL', 'LENGTH'];

export interface CatalogueMaterial { label: string; color: string; categoryPage?: boolean }
export const CATALOGUE_MATERIALS: Record<string, CatalogueMaterial> = {
  CS: { label: 'Carbon Steel', color: '#1e3a8a' },
  SS: { label: 'Stainless Steel', color: '#166534' },
  GI: { label: 'Galvanized Iron', color: '#854d0e' },
  BMI: { label: 'Black Malleable Iron', color: '#3f3f46' },
  Brass: { label: 'Brass', color: '#92400e' },
  Bronze: { label: 'Bronze', color: '#9a3412' },
  Copper: { label: 'Copper', color: '#b45309' },
  PVC: { label: 'PVC', color: '#1d4ed8' },
  CPVC: { label: 'CPVC', color: '#6d28d9' },
  PPR: { label: 'PPR', color: '#065f46' },
  HDPE: { label: 'HDPE', color: '#7e22ce' },
  Electrical: { label: 'Electrical Items', color: '#b45309', categoryPage: true },
  'Safety Equipment': { label: 'Safety Equipment', color: '#dc2626', categoryPage: true },
  'Hardware & Tools': { label: 'Hardware & Tools', color: '#0891b2', categoryPage: true },
  Clamps: { label: 'Clamps', color: '#0f766e', categoryPage: true },
  Fasteners: { label: 'Fasteners', color: '#7c3aed', categoryPage: true },
  Gaskets: { label: 'Gaskets', color: '#be185d', categoryPage: true },
};

/** The catalogue's materials with those admins added (Settings → Materials) after the built-in ones, before the product groups. */
export function catalogueMaterials(materials: string[]): [string, CatalogueMaterial][] {
  const all = Object.entries(CATALOGUE_MATERIALS);
  const added = materials.filter((m) => !CATALOGUE_MATERIALS[m]).map((m): [string, CatalogueMaterial] => [m, { label: m, color: '#64748b' }]);
  return [...all.filter(([, m]) => !m.categoryPage), ...added, ...all.filter(([, m]) => m.categoryPage)];
}

// Catalogue order: the main butt-weld range first (elbow, equal tee, con/ecc reducer, reducer tee, cap, swage), then the rest.
const FITTING_SUBTYPES = ['Elbow', 'Tee', 'Con Red', 'Ecc Red', 'Reducer Tee', 'End Cap', 'Swage Nipple', 'Coupling', 'Bush', 'Sockolet', 'Weld Olet', 'Pipe Nipple', 'Hex Nipple', 'King Nipple', 'Union', 'Plug', 'Female Adapter', 'Male Adapter', 'Welding Boss'];

export const CATALOGUE_SUBTYPES: Record<string, string[]> = {
  Valves: ['Gate Valve', 'Ball Valve', 'Check Valve', 'Globe Valve', 'Butterfly Valve', 'Y Stainer', 'Air Vents', 'Storm Valve', 'Angle Valve', 'Hose Valve'],
  'Pipes & Tubes': ['Seamless Pipe (SMLS)', 'ERW Pipe', 'Welded Pipe', 'Square Tube', 'Rectangular Tube', 'Round Tube', 'Half Pipe', 'Line Pipe'],
  Fittings: FITTING_SUBTYPES,
  'Forged Steel Fittings': FITTING_SUBTYPES,
  Flanges: ['Slip-On', 'Socket Weld', 'Blind', 'Threaded', 'Lap Joint', 'Weld Neck'],
  'Rods / Bars / Beams': ['Round Bar', 'Flat Bar', 'Hex Bar', 'Square Bar', 'Angle Bar', 'Channel Bar', 'I-Beam', 'H-Beam'],
  Electrical: ['Cable', 'Conduit', 'Junction Box', 'Switch', 'MCB', 'Panel', 'Cable Tray', 'Gland', 'Socket'],
  'Safety Equipment': ['Helmet', 'Gloves', 'Safety Boots', 'Harness', 'Goggles', 'Ear Muffs', 'Hi-Vis Vest', 'Face Shield', 'Safety Net'],
  Instruments: ['Pressure Gauge', 'Temperature Gauge', 'Flow Meter', 'Level Sensor', 'Transmitter', 'Valve Actuator', 'Control Valve'],
  Other: [],
  'Hardware & Tools': ['Bolt & Nut', 'Washer', 'Stud Bolt', 'Anchor Bolt', 'Threaded Rod', 'Chain', 'Wire Rope', 'Clamp', 'Hanger', 'Support', 'Gasket', 'O-Ring', 'Seal'],
  Clamps: ['Pipe Clamp', 'U-Bolt Clamp', 'Grip Clamp', 'Beam Clamp', 'Hose Clamp', 'Cable Clamp', 'Rod Clamp', 'Saddle Clamp'],
  Fasteners: ['Bolt & Nut', 'Stud Bolt', 'Anchor Bolt', 'Hex Bolt', 'Eye Bolt', 'Carriage Bolt', 'Washer', 'Spring Washer', 'Flat Washer', 'Threaded Rod', 'Machine Screw', 'Self-Drilling Screw'],
  Gaskets: ['Ring Gasket', 'Full Face Gasket', 'Spiral Wound Gasket', 'Sheet Gasket', 'O-Ring', 'Rubber Seal', 'PTFE Gasket', 'Rubber Sheet', 'Expansion Joint'],
};

/** Sub-types offered in the product form (legacy SUBTYPES had only the first 9 categories). */
export function subtypesFor(category: string | null | undefined): string[] {
  return (category && CATALOGUE_SUBTYPES[category]) || [];
}

const CAT_ALIASES: Record<string, string> = {
  Pipes: 'Pipes & Tubes', Pipe: 'Pipes & Tubes', 'Pipe & Tube': 'Pipes & Tubes', 'Pipe & Tubes': 'Pipes & Tubes',
  'Forged Fittings': 'Forged Steel Fittings', Forged: 'Forged Steel Fittings',
  Rod: 'Rods / Bars / Beams', Rods: 'Rods / Bars / Beams', Bars: 'Rods / Bars / Beams', Beams: 'Rods / Bars / Beams',
};
export function normalizeCat(cat: string | null | undefined): string {
  if (!cat) return 'Other';
  return CAT_ALIASES[cat] ?? cat;
}

export type CatMatrix = Record<string, Record<string, boolean>>;
export function parseCatMatrix(raw: unknown): CatMatrix {
  if (!raw) return {};
  try { return typeof raw === 'string' ? JSON.parse(raw) : (raw as CatMatrix); } catch { return {}; }
}
/** Missing entry = enabled (legacy default: everything on). */
export function isCatEnabled(matrix: CatMatrix, material: string, category: string): boolean {
  return matrix[material]?.[category] !== false;
}

/** Products shown on a catalogue "material" tile. Category pages filter on category instead. */
export function productsForCatalogue<T extends { material: string | null; category: string | null }>(products: T[], mat: string): T[] {
  const isCatPage = CATALOGUE_MATERIALS[mat]?.categoryPage;
  return isCatPage
    ? products.filter((p) => (p.category || 'Other') === mat)
    : products.filter((p) => (p.material || 'Other') === mat);
}

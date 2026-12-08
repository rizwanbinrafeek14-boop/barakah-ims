// Product code rules — ported from legacy CB_TYPE_CODES / CB_MAT_CODES / generateCodeFromSequence / assembleCode.
export const CB_TYPE_CODES: Record<string, Record<string, string>> = {
  Valves: { 'Gate Valve': 'GV', 'Ball Valve': 'BV', 'Check Valve': 'CVT', 'Globe Valve': 'GLV', 'Butterfly Valve': 'BFV', 'Y Stainer': 'YS', 'Air Vents': 'AV', 'Storm Valve': 'STV', 'Angle Valve': 'ANV', 'Hose Valve': 'HV' },
  'Pipes & Tubes': { 'Seamless Pipe (SMLS)': 'PS', 'ERW Pipe': 'PERW', 'Welded Pipe': 'PWLD', 'Square Tube': 'TSQ', 'Rectangular Tube': 'TRC', 'Round Tube': 'TRD', 'Line Pipe': 'PL' },
  Fittings: { Coupling: 'CPL', Bush: 'BSH', 'End Cap': 'CAP', Sockolet: 'SOL', 'Weld Olet': 'WOL', Tee: 'TEE', 'Reducer Tee': 'RT', Elbow: 'EL', 'Con Red': 'CR', 'Ecc Red': 'ER', 'Pipe Nipple': 'PNPL', 'Swage Nipple': 'SN', 'Hex Nipple': 'HN', 'King Nipple': 'KN', Union: 'UN', Plug: 'PL', 'Welding Boss': 'WB', 'Female Adapter': 'FA', 'Male Adapter': 'MA' },
  'Forged Steel Fittings': { 'Socket Weld': 'SW', Threaded: 'THR', 'Weld Neck': 'WN' },
  Flanges: { 'Slip-On': 'FLSO', 'Socket Weld': 'FLSW', Blind: 'FLBL', Threaded: 'FLTHR', 'Lap Joint': 'FLLJ', 'Weld Neck': 'FLWN' },
  Clamps: { 'Pipe Clamp': 'CLP', 'U-Bolt Clamp': 'UBC', 'Grip Clamp': 'GRC', 'Beam Clamp': 'BEC', 'Hose Clamp': 'HCL', 'Cable Clamp': 'CCL', 'Saddle Clamp': 'SCL' },
  Fasteners: { 'Bolt & Nut': 'BN', 'Stud Bolt': 'SB', 'Anchor Bolt': 'AB', 'Hex Bolt': 'HB', 'Eye Bolt': 'EB', Washer: 'WSH', 'Spring Washer': 'SPW', 'Threaded Rod': 'TR' },
  Gaskets: { 'Ring Gasket': 'RG', 'Full Face Gasket': 'FFG', 'Spiral Wound Gasket': 'SWG', 'O-Ring': 'OR', 'Rubber Seal': 'RS', 'PTFE Gasket': 'PTFE', 'Sheet Gasket': 'SHG' },
  'Hardware & Tools': { 'Bolt & Nut': 'BN', 'Stud Bolt': 'SB', Gasket: 'GSK', 'O-Ring': 'OR' },
};

export const CB_MAT_CODES: Record<string, string> = {
  CS: 'CS', SS: 'SS', GI: 'GI', BMI: 'BMI', Brass: 'BRS', Bronze: 'BRZ', Copper: 'COP', PVC: 'PVC', CPVC: 'CP', PPR: 'PPR', HDPE: 'HDP',
};

export const SCHEDULES = ['40', '80', '160', '20', '10S', 'STD', 'XS', 'XXS', '150', '300', '600', '900', '1500', 'P10', 'P16', 'P25', 'P40', 'NPT', 'BSP'];

export const SIZE_CODES: { code: string; label: string }[] = [
  ['001', '1/8"'], ['002', '1/4"'], ['003', '3/8"'], ['004', '1/2"'], ['005', '3/4"'], ['006', '1"'], ['007', '1¼"'], ['008', '1½"'],
  ['009', '2"'], ['010', '2½"'], ['011', '3"'], ['012', '3½"'], ['013', '4"'], ['014', '5"'], ['015', '6"'], ['016', '8"'], ['017', '10"'],
  ['018', '12"'], ['019', '14"'], ['020', '16"'], ['021', '18"'], ['022', '20"'], ['023', '22"'], ['024', '24"'], ['025', '26"'], ['026', '28"'], ['027', '30"'],
].map(([code, label]) => ({ code, label }));

export function materialCode(mat: string): string {
  return CB_MAT_CODES[mat] || mat.substring(0, 3).toUpperCase();
}

/** Type code: lookup table → first 4 letters of sub-type → (sequence only) category initials. */
export function typeCode(category: string, subtype: string, allowCategoryInitials = false): string {
  if (CB_TYPE_CODES[category]?.[subtype]) return CB_TYPE_CODES[category][subtype];
  if (subtype.trim()) return subtype.replace(/\s+/g, '').substring(0, 4).toUpperCase();
  if (allowCategoryInitials && category) {
    return category.split(/[\s&/]+/).map((w) => w[0] || '').join('').toUpperCase().substring(0, 3);
  }
  return '';
}

function escapeRe(s: string) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

export interface SequenceInput { material: string; category: string; subtype: string; size: string }
export interface SequenceResult { code: string; previous: number }

/**
 * Next code in sequence, e.g. CS + GV + 40 → "CSGV40-009" when the highest CSGV*-NNN is 008.
 * Returns null when no type code can be derived (caller asks the user to pick a sub-type).
 */
export function nextSequenceCode(input: SequenceInput, existingCodes: Iterable<string | null | undefined>): SequenceResult | null {
  const { material, category, subtype, size } = input;
  if (!material && !category) return null;
  const tc = typeCode(category, subtype, true);
  if (!tc) return null;
  const sizeNum = size.trim().match(/^(\d+)(?:[^\d/]|$)/)?.[1] || '';
  const typePrefix = materialCode(material) + tc;
  const re = new RegExp('^' + escapeRe(typePrefix) + '[A-Z0-9]*-(\\d+)$', 'i');
  let max = 0;
  for (const c of existingCodes) {
    if (!c) continue;
    const m = c.trim().match(re);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return { code: `${typePrefix}${sizeNum}-${String(max + 1).padStart(3, '0')}`, previous: max };
}

export interface BuilderInput { material: string; category: string; subtype: string; schedule: string; size: string; suffix: string }
/** Code builder: MAT+TYPE+SCHEDULE-SIZECODE-SUFFIX. Empty string when no type code. */
export function assembleCode(i: BuilderInput): string {
  const tc = typeCode(i.category, i.subtype);
  if (!tc) return '';
  const parts = [materialCode(i.material) + tc + (i.schedule || '')];
  if (i.size) parts.push(i.size);
  const suffix = i.suffix.trim().toUpperCase();
  if (suffix) parts.push(suffix);
  return parts.join('-');
}

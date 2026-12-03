/**
 * Strict photo ↔ product matching. A photo only matches a product when the item TYPE is the same
 * (elbow ≠ tee ≠ reducer…), the ANGLE agrees (45°/90°/180°) and the MATERIAL does not conflict
 * (stainless ≠ carbon/black). Loose shared words such as "steel" or "pipe" no longer count.
 */
export interface Traits { type: string | null; angle: string | null; material: string | null }

const TYPES: [string, RegExp][] = [
  ['ecc-red', /ecc(entric)?\.?\s*red|eccentric/],
  ['con-red', /con(c|centric)?\.?\s*red|concentric/],
  ['reducer', /reducer|\bred\b/],
  ['return', /return\s*bend|\bu[- ]?bend|\b180\b/],
  ['elbow', /elbow|\belb\b|\bbend\b/],
  ['tee', /\btee\b/],
  ['cap', /end\s*cap|\bcap\b/],
  ['stub-end', /stub\s*end|lap\s*joint\s*stub/],
  ['coupling', /coupling/],
  ['bush', /\bbush(ing)?\b/],
  ['nipple', /nipple/],
  ['olet', /olet/],
  ['ball-valve', /ball\s*valve/],
  ['gate-valve', /gate\s*valve/],
  ['check-valve', /check\s*valve|non[- ]return/],
  ['globe-valve', /globe\s*valve/],
  ['butterfly-valve', /butterfly/],
  ['strainer', /strainer|stainer/],
  ['flange', /flange/],
  ['pipe', /\bpipe\b|\btube\b/],
];

export function traits(text: string): Traits {
  const t = text.toLowerCase().replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ');
  const type = TYPES.find(([, re]) => re.test(t))?.[0] ?? null;
  const angle = type === 'return' ? '180' : (t.match(/\b(45|90)\s*(°|deg|degree)?/)?.[1] ?? null);
  const material = /stainless|\bss\b|\bss ?(304|316)|\b(304|316)l?\b/.test(t) ? 'SS'
    : /carbon|black|\bcs\b|a234|wpb|a106/.test(t) ? 'CS'
    : /galvani[sz]ed|\bgi\b/.test(t) ? 'GI'
    : /\bbrass\b/.test(t) ? 'Brass' : /\bbronze\b/.test(t) ? 'Bronze' : /\bcopper\b/.test(t) ? 'Copper'
    : /\bpvc\b/.test(t) ? 'PVC' : /\bppr\b/.test(t) ? 'PPR' : /\bhdpe\b/.test(t) ? 'HDPE' : null;
  return { type, angle, material };
}

export interface ProductLike { name: string; sub_type?: string | null; category?: string | null; material?: string | null }

export function productTraits(p: ProductLike): Traits {
  const a = traits(`${p.name} ${p.sub_type || ''}`);
  const m = p.material ? traits(p.material).material ?? (p.material.toUpperCase() as string) : null;
  return { ...a, material: a.material ?? m };
}

/** 0 = reject. Higher = more specific match. Photos whose name gives no type never match. */
export function matchScore(photoName: string, p: ProductLike): number {
  const ph = traits(photoName), pr = productTraits(p);
  if (!ph.type || !pr.type || ph.type !== pr.type) return 0;
  if (['elbow', 'return'].includes(ph.type) && ph.angle !== pr.angle) return 0;
  if (ph.angle && pr.angle && ph.angle !== pr.angle) return 0;
  if (ph.material && pr.material && ph.material !== pr.material) return 0;
  return 2 + (ph.angle && ph.angle === pr.angle ? 1 : 0) + (ph.material && ph.material === pr.material ? 2 : 0);
}

/** True when the photo's name clearly says it is a different item than the product (used to find past mistakes). */
export function clearlyWrong(photoName: string, p: ProductLike): boolean {
  const ph = traits(photoName);
  if (!ph.type) return false; // unnamed photo: can't judge
  return matchScore(photoName, p) === 0;
}

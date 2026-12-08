import type { Role } from './types';

/** Features (nav keys) the admin has switched off for each employee role. Admins always see everything. */
export type FeatureOff = Record<'manager' | 'viewer', string[]>;
export const NO_FEATURES_OFF: FeatureOff = { manager: [], viewer: [] };

/** Pages every signed-in user keeps, so nobody is locked out of the app. */
export const ALWAYS_ON = new Set(['dashboard']);

const RANK: Record<Role, number> = { viewer: 0, manager: 1, admin: 2 };

export function parseFeatureOff(raw: string | undefined): FeatureOff {
  try {
    const v = JSON.parse(raw || '{}');
    const list = (x: unknown) => (Array.isArray(x) ? x.filter((k): k is string => typeof k === 'string') : []);
    return { manager: list(v.manager), viewer: list(v.viewer) };
  } catch { return NO_FEATURES_OFF; }
}

/** May `role` use a feature that needs `needs` (its built-in minimum role)? The admin can only take features away, not grant more. */
export function canUse(key: string, needs: Role | undefined, role: Role, off: FeatureOff): boolean {
  if (needs && RANK[role] < RANK[needs]) return false;
  if (role === 'admin' || ALWAYS_ON.has(key)) return true;
  return !off[role].includes(key);
}

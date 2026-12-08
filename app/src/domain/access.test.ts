import { describe, expect, it } from 'vitest';
import { canUse, parseFeatureOff } from './access';

describe('employee feature access', () => {
  const off = parseFeatureOff(JSON.stringify({ manager: ['shop'], viewer: ['shop', 'invoices', 'dashboard'] }));
  it('switches features off per role', () => {
    expect(canUse('shop', undefined, 'manager', off)).toBe(false);
    expect(canUse('invoices', undefined, 'manager', off)).toBe(true);
    expect(canUse('invoices', undefined, 'viewer', off)).toBe(false);
  });
  it('never takes anything from admins, never removes the dashboard, never grants above the role', () => {
    expect(canUse('shop', undefined, 'admin', off)).toBe(true);
    expect(canUse('dashboard', undefined, 'viewer', off)).toBe(true);
    expect(canUse('suppliers', 'admin', 'manager', parseFeatureOff(''))).toBe(false);
  });
  it('reads bad or empty settings as "all on"', () => {
    expect(parseFeatureOff('not json')).toEqual({ manager: [], viewer: [] });
    expect(parseFeatureOff(JSON.stringify({ manager: 'shop' }))).toEqual({ manager: [], viewer: [] });
  });
});

import { describe, expect, it } from 'vitest';
import type { Product } from '@/domain/types';
import { exportGroups } from './exportExcel';

const p = (id: string, o: Partial<Product>): Product => ({ id, name: '', code: null, material: null, category: null, sub_type: null, unit: 'PCS', size: null, brand: null, description: null, price: null, qty_bv: 0, qty_is: 0, qty_sw: 0, min_qty: null, photo_url: null, ...o });

describe('excel export groups', () => {
  it('material (built-in order, spelling merged), then sub-category, then size', () => {
    const gs = exportGroups([
      p('a', { name: 'Duplex Tee 2"', material: 'Duplex', sub_type: 'Tee', size: '2"' }),
      p('b', { name: 'CS Gate Valve 2"', material: 'cs', sub_type: 'Gate Valve', size: '2"' }),
      p('c', { name: 'CS Gate Valve 1/2"', material: 'CS', sub_type: 'gate valve ', size: '1/2"' }),
      p('d', { name: 'SS Ball Valve 1"', material: 'SS', sub_type: 'Ball Valve', size: '1"' }),
      p('e', { name: 'CS Pipe', material: 'CS' }),
      p('f', { name: 'Widget', material: null }),
      p('g', { name: 'CPVC TEE 1"', material: null, sub_type: 'Tee' }),
    ]);
    expect(gs.map((g) => g.material)).toEqual(['SS', 'CS', 'CPVC', 'DUPLEX', 'No material']);
    const cs = gs[1];
    expect(cs.label).toBe('CS — Carbon Steel');
    expect(cs.subs.map((s) => [s.name, s.items.map((x) => x.id)])).toEqual([['Gate Valve', ['c', 'b']], ['General', ['e']]]);
  });
});

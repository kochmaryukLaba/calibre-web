import { describe, expect, it } from 'vitest';
import { quickSearch } from './quickSearch.ts';
import type { OrderView } from './types.ts';

const order = (n: number, over: Record<string, unknown> = {}) =>
  ({
    id: `o${n}`,
    number: `CS-${n}`,
    status: 'received',
    startsAt: `2026-12-${String(n % 28 || 1).padStart(2, '0')}T10:00:00.000Z`,
    client: { id: `c${n}`, name: 'Elena Rostova', phone: '+1 (212) 555-0188' },
    watch: { brand: 'Vaurelle', model: 'Carré Louis', reference: 'VS-3801', serial: 'DX-7741 2905' },
    watchmaker: { name: 'Claire Beaumont' },
    ...over,
  }) as unknown as OrderView;
const titles = (orders: OrderView[], q: string) => quickSearch(orders, q).map((h) => h.title);

describe('quickSearch', () => {
  it('finds an order however its number, phone or serial is typed', () => {
    for (const q of ['CS-1036', 'cs1036', '1036', '2125550188', '212 555', 'dx7741', 'carre']) {
      expect(titles([order(1036)], q)[0], q).toBe('CS-1036 · Vaurelle Carré Louis');
    }
  });

  it('needs every word, in any order and field', () => {
    expect(titles([order(1036)], 'louis elena')).toHaveLength(1);
    expect(titles([order(1036)], 'elena henrik')).toEqual([]);
  });

  it('puts open orders before closed ones and limits the list', () => {
    const many = [
      order(1001, { status: 'delivered', startsAt: '2027-01-01T10:00:00.000Z' }),
      ...Array.from({ length: 8 }, (_, i) => order(1002 + i)),
    ];
    const orders = quickSearch(many, 'vaurelle');
    expect(orders).toHaveLength(6);
    expect(orders.some((h) => h.id === 'order-o1001')).toBe(false);
  });

  it('lists one client once and links to them', () => {
    const client = { id: 'c1', name: 'Elena Rostova', phone: '+1 (212) 555-0188' };
    const hits = quickSearch([order(1, { client }), order(2, { client })], 'rostova');
    expect(hits.filter((h) => h.group === 'Clients').map((h) => h.to)).toEqual([
      '/workshop/clients?client=c1',
    ]);
  });

  it('offers pages before anything is typed', () => {
    expect(new Set(quickSearch([order(1)], '  -').map((h) => h.group))).toEqual(new Set(['Go to']));
  });
});

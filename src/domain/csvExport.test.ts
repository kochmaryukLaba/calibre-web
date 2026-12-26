import { describe, expect, it } from 'vitest';
import { buildClientsCsv, buildOrdersCsv } from './csvExport.ts';
import { CATALOG } from '../data/catalog.ts';
import { createDemoSnapshot } from '../data/seed.ts';
import { buildOrderViews } from './orderView.ts';

describe('csvExport', () => {
  it('serializes orders into RFC-4180 CSV with headers and timing columns', () => {
    const snap = createDemoSnapshot(CATALOG);
    const views = buildOrderViews(snap, CATALOG);
    const csv = buildOrdersCsv(views.slice(0, 2));
    const lines = csv.split('\r\n');

    expect(lines.length).toBe(3);
    expect(lines[0]).toContain('Order Number,Status,Client Name');
    expect(lines[1]).toContain(views[0].number);
    expect(lines[1]).toContain(views[0].client.name);
  });

  it('neutralizes formula injection and escapes commas/quotes in client CSV', () => {
    const csv = buildClientsCsv([
      {
        client: {
          id: 'c1',
          name: '=CMD("bad"), "Jr."',
          phone: '+1 555 0100',
        },
        watches: [],
        orderCount: 1,
        totalSpend: 830,
      },
    ]);
    const lines = csv.split('\r\n');
    expect(lines[1]).toContain(`"'=CMD(""bad""), ""Jr."""`);
  });
});

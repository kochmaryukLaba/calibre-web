import { describe, expect, it } from 'vitest';
import { CATALOG } from '../data/catalog.ts';
import { createDemoSnapshot } from '../data/seed.ts';
import { buildBenchSchedule, parseDateKey, shiftDateKey } from './benchSchedule.ts';
import { calculateWorkshopKpi } from './kpi.ts';
import { buildOrderViews } from './orderView.ts';

const NOW = '2026-12-26T12:00:00.000Z';
const snapshot = createDemoSnapshot(CATALOG, NOW);
const orders = buildOrderViews(snapshot, CATALOG);

describe('bench schedule', () => {
  it('books the same minutes as the Overview load for the same seven days', () => {
    const week = buildBenchSchedule(CATALOG, orders, '2026-12-26', 7);
    const kpi = calculateWorkshopKpi(CATALOG, snapshot.bookings, NOW);
    const sum = (pick: 'bookedMinutes' | 'availableMinutes') =>
      week.rows.reduce((total, row) => total + row[pick], 0);

    expect(kpi.bookedMinutes7d).toBeGreaterThan(0);
    expect(sum('bookedMinutes')).toBe(kpi.bookedMinutes7d);
    expect(sum('availableMinutes')).toBe(kpi.availableMinutes7d);
  });

  it('splits work that runs past closing into one block per day', () => {
    const base = orders.find((o) => o.id === 'bk-1040')!;
    const long = {
      ...base,
      startsAt: '2026-12-30T17:00:00.000Z',
      endsAt: '2026-12-31T12:30:00.000Z',
    };
    const row = buildBenchSchedule(CATALOG, [long], '2026-12-30', 2).rows.find(
      (r) => r.watchmaker.id === base.watchmakerId,
    )!;
    const [first] = row.days[0].blocks;
    const [second] = row.days[1].blocks;

    expect(first).toMatchObject({
      endsAt: '2026-12-30T19:00:00.000Z',
      minutes: 120,
      to: 1,
      continuesFromPreviousDay: false,
      continuesNextDay: true,
    });
    expect(second).toMatchObject({
      startsAt: '2026-12-31T10:00:00.000Z',
      minutes: 150,
      from: 0,
      continuesFromPreviousDay: true,
      continuesNextDay: false,
    });
  });

  it('does not continue work that ends exactly at closing', () => {
    const base = orders.find((o) => o.id === 'bk-1040')!;
    const exact = {
      ...base,
      startsAt: '2026-12-30T10:00:00.000Z',
      endsAt: '2026-12-30T19:00:00.000Z',
    };
    const row = buildBenchSchedule(CATALOG, [exact], '2026-12-30', 2).rows.find(
      (r) => r.watchmaker.id === base.watchmakerId,
    )!;
    expect(row.days[0].blocks[0].continuesNextDay).toBe(false);
    expect(row.days[1].blocks).toHaveLength(0);
    expect(row.loadPct).toBe(50);
  });

  it('leaves out cancelled orders and keeps idle watchmakers', () => {
    const cancelled = orders.map((o) => ({ ...o, status: 'cancelled' as const }));
    const day = buildBenchSchedule(CATALOG, cancelled, '2026-12-26', 1);
    expect(day.rows).toHaveLength(CATALOG.watchmakers.length);
    expect(day.rows.every((r) => r.bookedMinutes === 0)).toBe(true);
  });

  it('accepts only real dates and shifts across a year', () => {
    expect(parseDateKey('2026-02-30')).toBeNull();
    expect(parseDateKey('tomorrow')).toBeNull();
    expect(shiftDateKey('2026-12-31', 1)).toBe('2027-01-01');
  });
});

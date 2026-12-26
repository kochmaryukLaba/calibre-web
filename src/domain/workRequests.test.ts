import { describe, expect, it } from 'vitest';
import { CATALOG } from '../data/catalog.ts';
import { computeEndsAt } from './schedule.ts';
import {
  canProposeWork,
  extendEndsAt,
  isBlockedByPendingWork,
  listProposableWork,
  previewWorkImpact,
} from './workRequests.ts';

const hours = CATALOG.studioHours;

describe('additional work', () => {
  it('extends the plan exactly as if the work had been booked from the start', () => {
    const start = '2027-01-15T10:00:00.000Z';
    const early = '2027-01-15T11:00:00.000Z';
    for (const [base, extra] of [[455, 85], [455, 86], [540, 40], [125, 700]]) {
      expect(
        extendEndsAt(computeEndsAt(start, base, hours), extra, early, hours),
      ).toBe(computeEndsAt(start, base + extra, hours));
    }
  });

  it('counts from now when the planned completion has passed', () => {
    expect(
      extendEndsAt('2027-01-15T17:35:00.000Z', 85, '2027-01-16T12:00:30.000Z', hours),
    ).toBe('2027-01-16T13:25:00.000Z');
  });

  it('applies the order discount to the extra price', () => {
    // 595 at 10% is 536; 595 + 180 = 775 at 10% is 698
    const impact = previewWorkImpact(
      { subtotal: 595, total: 536, discountPct: 10, endsAt: '2027-01-15T12:00:00.000Z' },
      { price: 180, minutes: 60 },
      '2027-01-15T10:00:00.000Z',
      hours,
    );
    expect(impact).toEqual({
      subtotal: 775,
      total: 698,
      totalDelta: 162,
      endsAt: '2027-01-15T13:00:00.000Z',
    });
  });

  it('offers only work that is not in the order or already pending', () => {
    const all = listProposableWork(CATALOG, 'dress', [], []);
    expect(all).toHaveLength(8);
    const rest = listProposableWork(
      CATALOG,
      'dress',
      [{ id: 'i', bookingId: 'b', serviceId: 'overhaul', zoneId: 'movement', serviceName: '', price: 1, minutes: 1 }],
      [
        { id: 'r', bookingId: 'b', serviceId: 'ultrasonic', zoneId: null, serviceName: '', price: 1, minutes: 1, note: '', status: 'pending', createdAt: '', decidedAt: null },
        { id: 'd', bookingId: 'b', serviceId: 'case_polish', zoneId: 'case_bracelet', serviceName: '', price: 1, minutes: 1, note: '', status: 'declined', createdAt: '', decidedAt: '' },
      ],
    ).map((o) => o.serviceId);
    expect(rest).toHaveLength(6);
    expect(rest).not.toContain('overhaul');
    expect(rest).not.toContain('ultrasonic');
    expect(rest).toContain('case_polish');
  });

  it('knows when work can be proposed and when an order has to wait', () => {
    expect(['received', 'diagnostics', 'in_service', 'timing_test', 'ready', 'delivered', 'cancelled'].filter((s) => canProposeWork(s as never))).toEqual(['diagnostics', 'in_service', 'timing_test']);
    expect(isBlockedByPendingWork('ready', [{ status: 'pending' }])).toBe(true);
    expect(isBlockedByPendingWork('ready', [{ status: 'declined' }])).toBe(false);
    expect(isBlockedByPendingWork('timing_test', [{ status: 'pending' }])).toBe(false);
  });
});

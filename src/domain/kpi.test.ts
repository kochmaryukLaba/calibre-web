import { describe, expect, it } from 'vitest';
import { CATALOG } from '../data/catalog.ts';
import { calculateWorkshopKpi, canTransitionStatus } from './kpi.ts';
import type { Booking } from './types.ts';

function makeBooking(overrides: Partial<Booking>): Booking {
  return {
    id: 'bk-kpi',
    number: 'CS-8001',
    clientId: 'cl-1',
    watchId: 'wt-1',
    watchmakerId: 'henrik',
    handoffMode: 'studio',
    startsAt: '2026-12-26T10:00:00.000Z',
    endsAt: '2026-12-26T14:00:00.000Z',
    status: 'received',
    discountPct: 0,
    subtotal: 500,
    total: 500,
    notes: '',
    createdAt: '2026-12-25T10:00:00.000Z',
    deliveredAt: null,
    rescheduledFrom: null,
    cancelledByClient: false,
    ...overrides,
  };
}

describe('Workshop KPI & status transitions', () => {
  it('computes 30-day revenue, average ticket, active orders, and 7-day load', () => {
    const nowIso = '2026-12-25T12:00:00.000Z';
    const bookings: Booking[] = [
      // Delivered within 30 days
      makeBooking({
        id: 'd1',
        status: 'delivered',
        total: 600,
        deliveredAt: '2026-12-20T16:00:00.000Z',
        startsAt: '2026-12-18T10:00:00.000Z',
        endsAt: '2026-12-18T14:00:00.000Z',
      }),
      makeBooking({
        id: 'd2',
        status: 'delivered',
        total: 900,
        deliveredAt: '2026-12-10T16:00:00.000Z',
        startsAt: '2026-12-08T10:00:00.000Z',
        endsAt: '2026-12-08T14:00:00.000Z',
      }),
      // Delivered > 30 days ago (excluded from 30d revenue)
      makeBooking({
        id: 'd3',
        status: 'delivered',
        total: 1200,
        deliveredAt: '2026-11-01T16:00:00.000Z',
        startsAt: '2026-10-29T10:00:00.000Z',
        endsAt: '2026-10-29T14:00:00.000Z',
      }),
      // Active in next 7 days (540 min = 1 full day)
      makeBooking({
        id: 'a1',
        status: 'in_service',
        total: 830,
        startsAt: '2026-12-26T10:00:00.000Z',
        endsAt: '2026-12-26T19:00:00.000Z',
      }),
      // Cancelled in next 7 days (excluded from active & load)
      makeBooking({
        id: 'c1',
        status: 'cancelled',
        total: 400,
        startsAt: '2026-12-27T10:00:00.000Z',
        endsAt: '2026-12-27T19:00:00.000Z',
      }),
    ];

    const kpi = calculateWorkshopKpi(CATALOG, bookings, nowIso);
    expect(kpi.revenue30d).toBe(1500);
    expect(kpi.deliveredCount30d).toBe(2);
    expect(kpi.averageTicket30d).toBe(750);
    expect(kpi.activeOrdersCount).toBe(1);
    expect(kpi.bookedMinutes7d).toBe(540);
    // 4 watchmakers * 7 days * 540 min = 15,120 min -> 540 / 15120 = 3.57% -> 4%
    expect(kpi.availableMinutes7d).toBe(15120);
    expect(kpi.watchmakerLoad7dPct).toBe(4);
    expect(kpi.dailyRevenue30d).toHaveLength(30);
  });

  it('enforces allowed status transitions', () => {
    expect(canTransitionStatus('received', 'delivered')).toBe(true);
    expect(canTransitionStatus('delivered', 'in_service')).toBe(true);
    expect(canTransitionStatus('received', 'cancelled')).toBe(true);
    expect(canTransitionStatus('diagnostics', 'cancelled')).toBe(true);
    expect(canTransitionStatus('in_service', 'cancelled')).toBe(true);
    expect(canTransitionStatus('timing_test', 'cancelled')).toBe(false);
    expect(canTransitionStatus('ready', 'cancelled')).toBe(false);
    expect(canTransitionStatus('delivered', 'cancelled')).toBe(false);
    expect(canTransitionStatus('cancelled', 'received')).toBe(false);
  });
});

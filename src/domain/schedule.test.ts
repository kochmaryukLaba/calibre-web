import { describe, expect, it } from 'vitest';
import { CATALOG } from '../data/catalog.ts';
import {
  computeEndsAt,
  getAvailableSlots,
  intervalsOverlap,
} from './schedule.ts';
import type { Booking } from './types.ts';

const { studioHours } = CATALOG;

function makeBooking(overrides: Partial<Booking>): Booking {
  return {
    id: 'bk-test',
    number: 'CS-9001',
    clientId: 'cl-1',
    watchId: 'wt-1',
    watchmakerId: 'henrik',
    handoffMode: 'studio',
    startsAt: '2026-12-28T10:00:00.000Z',
    endsAt: '2026-12-28T12:00:00.000Z',
    status: 'received',
    discountPct: 0,
    subtotal: 245,
    total: 245,
    notes: '',
    createdAt: '2026-12-27T10:00:00.000Z',
    deliveredAt: null,
    rescheduledFrom: null,
    cancelledByClient: false,
    ...overrides,
  };
}

describe('Studio working hours & slot calculation', () => {
  it('finishes within the same studio day when duration fits before 19:00 UTC', () => {
    expect(
      computeEndsAt('2026-12-28T10:00:00.000Z', 240, studioHours),
    ).toBe('2026-12-28T14:00:00.000Z');
  });

  it('handles exact 19:00 UTC boundary without spilling to the next day', () => {
    expect(
      computeEndsAt('2026-12-28T15:00:00.000Z', 240, studioHours),
    ).toBe('2026-12-28T19:00:00.000Z');
  });

  it('rolls over to 10:00 UTC next day (docs/03-data.md example: 455 min from 14:00 -> next day 12:35 UTC)', () => {
    expect(
      computeEndsAt('2026-12-28T14:00:00.000Z', 455, studioHours),
    ).toBe('2026-12-29T12:35:00.000Z');
  });

  it('rolls across multiple days for large restorations (775 min from 17:00)', () => {
    // 17:00-19:00 = 120 min (655 left) -> Day+1 10:00-19:00 = 540 min (115 left) -> Day+2 10:00-11:55
    expect(
      computeEndsAt('2026-12-28T17:00:00.000Z', 775, studioHours),
    ).toBe('2026-12-30T11:55:00.000Z');
  });

  it('treats half-open intervals [start, end) touching at boundary as non-overlapping', () => {
    expect(
      intervalsOverlap(
        '2026-12-28T10:00:00.000Z',
        '2026-12-28T12:00:00.000Z',
        '2026-12-28T12:00:00.000Z',
        '2026-12-28T14:00:00.000Z',
      ),
    ).toBe(false);

    expect(
      intervalsOverlap(
        '2026-12-28T10:00:00.000Z',
        '2026-12-28T12:05:00.000Z',
        '2026-12-28T12:00:00.000Z',
        '2026-12-28T14:00:00.000Z',
      ),
    ).toBe(true);
  });

  it('filters out past slots and overlapping bookings for a watchmaker', () => {
    const bookings = [
      makeBooking({
        watchmakerId: 'henrik',
        startsAt: '2026-12-28T12:00:00.000Z',
        endsAt: '2026-12-28T14:00:00.000Z',
      }),
    ];

    const slots = getAvailableSlots({
      catalog: CATALOG,
      bookings,
      dateUtc: '2026-12-28',
      durationMinutes: 120,
      watchmakerId: 'henrik',
      nowIso: '2026-12-28T10:30:00.000Z',
    });

    // 10:00 is past; 11:00 (11-13) overlaps 12-14; 12:00 overlaps; 13:00 overlaps;
    // 14:00 (14-16), 15:00, 16:00, 17:00 are free.
    expect(slots.map((s) => s.startsAt)).toEqual([
      '2026-12-28T14:00:00.000Z',
      '2026-12-28T15:00:00.000Z',
      '2026-12-28T16:00:00.000Z',
      '2026-12-28T17:00:00.000Z',
    ]);
  });

  it('ignores cancelled bookings when computing free slots', () => {
    const bookings = [
      makeBooking({
        watchmakerId: 'henrik',
        startsAt: '2026-12-28T10:00:00.000Z',
        endsAt: '2026-12-28T18:00:00.000Z',
        status: 'cancelled',
      }),
    ];

    const slots = getAvailableSlots({
      catalog: CATALOG,
      bookings,
      dateUtc: '2026-12-28',
      durationMinutes: 60,
      watchmakerId: 'henrik',
      nowIso: '2026-12-27T12:00:00.000Z',
    });

    expect(slots).toHaveLength(8); // 10:00..17:00 inclusive
  });

  it('assigns an available watchmaker when watchmakerId is "any"', () => {
    const bookings = [
      makeBooking({
        watchmakerId: 'henrik',
        startsAt: '2026-12-28T10:00:00.000Z',
        endsAt: '2026-12-28T12:00:00.000Z',
      }),
    ];

    const slots = getAvailableSlots({
      catalog: CATALOG,
      bookings,
      dateUtc: '2026-12-28',
      durationMinutes: 60,
      watchmakerId: 'any',
      nowIso: '2026-12-27T12:00:00.000Z',
    });

    const tenAm = slots.find((s) => s.startsAt === '2026-12-28T10:00:00.000Z');
    expect(tenAm).toBeDefined();
    expect(tenAm?.watchmakerId).toBe('claire');
    expect(tenAm?.availableWatchmakerIds).toEqual(['claire', 'kenji', 'marco']);
  });
});

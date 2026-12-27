import { describe, expect, it } from 'vitest';
import { calculateWorkshopKpi } from '../domain/kpi.ts';
import { getAvailableSlots } from '../domain/schedule.ts';
import { CATALOG } from './catalog.ts';
import { HISTORY_CLIENTS, HISTORY_VISITS, HISTORY_WATCHES } from './demoHistory.ts';
import { createDemoSnapshot } from './seed.ts';

const now = '2026-12-27T12:00:00.000Z';
const snapshot = createDemoSnapshot(CATALOG, now);
const delivered = snapshot.bookings.filter((b) => b.status === 'delivered');

describe('demo history', () => {
  it('grows from a handful of orders to a busy workshop', () => {
    const months = Array.from({ length: 6 }, (_, m) => {
      const from = Date.parse(now) - (6 - m) * 30 * 86_400_000;
      return delivered.filter((b) => {
        const at = Date.parse(b.deliveredAt!);
        return at >= from && at < from + 30 * 86_400_000;
      }).length;
    });
    for (let m = 1; m < 6; m++) expect(months[m]).toBeGreaterThan(months[m - 1]);
    expect(months[5]).toBeGreaterThan(months[0] * 8);
  });

  it('never gives a watchmaker two orders at once', () => {
    const active = snapshot.bookings
      .filter((b) => b.status !== 'cancelled')
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    for (const { id } of CATALOG.watchmakers) {
      const own = active.filter((b) => b.watchmakerId === id);
      for (let i = 1; i < own.length; i++) {
        expect(Date.parse(own[i].startsAt), own[i].number).toBeGreaterThanOrEqual(
          Date.parse(own[i - 1].endsAt),
        );
      }
    }
  });

  it('keeps every date in order and out of the future', () => {
    for (const b of snapshot.bookings) {
      expect(Date.parse(b.createdAt), b.number).toBeLessThanOrEqual(Date.parse(b.startsAt));
      if (b.deliveredAt) {
        expect(Date.parse(b.deliveredAt), b.number).toBeGreaterThan(Date.parse(b.endsAt));
        expect(Date.parse(b.deliveredAt), b.number).toBeLessThan(Date.parse(now));
      }
    }
  });

  it('numbers orders in the sequence they were booked, below the next number', () => {
    const numbers = HISTORY_VISITS.map((v) => v[0]);
    expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
    expect(new Set(snapshot.bookings.map((b) => b.number)).size).toBe(snapshot.bookings.length);
    expect(numbers.at(-1)).toBe(1029);
    const booked = HISTORY_VISITS.map((v) => v[9]);
    expect(booked).toEqual([...booked].sort((a, b) => a - b));
  });

  it('uses each name, phone and serial once and phones kept for fiction', () => {
    const { clients, watches } = snapshot;
    expect(new Set(clients.map((c) => c.name)).size).toBe(clients.length);
    expect(new Set(clients.map((c) => c.phone)).size).toBe(clients.length);
    for (const [, phone] of HISTORY_CLIENTS) expect(phone).toMatch(/^\+1 \(\d{3}\) 555-01\d{2}$/);
    const serials = watches.map((w) => w.serial).filter(Boolean);
    expect(new Set(serials).size).toBe(serials.length);
    expect(HISTORY_WATCHES.every((w) => HISTORY_CLIENTS[w[0]])).toBe(true);
  });

  it('leaves room to book in the coming week', () => {
    const { watchmakerLoad7dPct } = calculateWorkshopKpi(CATALOG, snapshot.bookings, now);
    expect(watchmakerLoad7dPct).toBeGreaterThan(25);
    expect(watchmakerLoad7dPct).toBeLessThan(70);
    const free = (day: number, watchmakerId: string) =>
      getAvailableSlots({
        catalog: CATALOG,
        bookings: snapshot.bookings,
        dateUtc: new Date(Date.parse(now) + day * 86_400_000).toISOString().slice(0, 10),
        durationMinutes: 455,
        watchmakerId,
        nowIso: now,
      }).length;
    const days = [1, 2, 3, 4, 5, 6, 7];
    // A complete service of a chronograph fits on each day the booking page offers
    for (const day of days) expect(free(day, 'any'), `day ${day}`).toBeGreaterThan(0);
    for (const { id } of CATALOG.watchmakers) {
      expect(days.some((day) => free(day, id) > 0), id).toBe(true);
    }
  });
});

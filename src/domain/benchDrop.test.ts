import { describe, expect, it } from 'vitest';
import catalogJson from '../data/catalog.json';
import { freeSlotsByWatchmaker, hourAtDrop, startAtHour } from './benchDrop.ts';
import type { Booking, Catalog, OrderView } from './types.ts';

const catalog = catalogJson as unknown as Catalog;
const hours = catalog.studioHours;
const share = 1 / (hours.closeHourUtc - hours.openHourUtc);

const booking = (id: string, watchmakerId: string, from: number, to: number) =>
  ({
    id,
    watchmakerId,
    status: 'received',
    startsAt: startAtHour('2026-12-29', from),
    endsAt: startAtHour('2026-12-29', to),
    totalMinutes: (to - from) * 60,
  }) as unknown as OrderView;

describe('hourAtDrop', () => {
  it('snaps to the nearest full hour', () => {
    expect(hourAtDrop(0, share * 2.4, hours)).toBe(hours.openHourUtc + 2);
    expect(hourAtDrop(share * 3, -share * 0.6, hours)).toBe(hours.openHourUtc + 2);
  });

  it('stays inside the hours when work can start', () => {
    expect(hourAtDrop(0, -2, hours)).toBe(hours.openHourUtc);
    expect(hourAtDrop(0.5, 2, hours)).toBe(hours.lastStartHourUtc);
  });
});

describe('freeSlotsByWatchmaker', () => {
  const order = booking('a', 'henrik', 10, 12);
  const other = booking('b', 'claire', 13, 15);
  const free = freeSlotsByWatchmaker(
    catalog,
    order,
    [order, other] as readonly Booking[],
    '2026-12-29',
    '2026-12-27T12:00:00.000Z',
  );
  const starts = (id: string) => free.get(id)!.map((s) => new Date(s.startsAt).getUTCHours());

  it('covers every watchmaker', () => {
    expect([...free.keys()]).toEqual(catalog.watchmakers.map((w) => w.id));
  });

  it('leaves out the current time only for the current watchmaker', () => {
    expect(starts('henrik')).not.toContain(10);
    expect(starts('henrik')).toContain(11);
    expect(starts('claire')).toContain(10);
  });

  it('leaves out hours that would run into another booking', () => {
    expect(starts('claire')).toContain(11);
    expect(starts('claire')).not.toContain(12);
    expect(starts('claire')).not.toContain(14);
    expect(starts('claire')).toContain(15);
  });
});

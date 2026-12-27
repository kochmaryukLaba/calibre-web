import { beforeEach, describe, expect, it } from 'vitest';
import { CATALOG } from './catalog.ts';
import { LocalSource } from './LocalSource.ts';
import { listRescheduleSlots } from '../domain/clientChanges.ts';

// Seed relative to this day: CS-1040 (Henrik, 175 min) starts Dec 28 at 10:00, CS-1035 is on his bench today
const ORDER = 'bk-1040';

describe('LocalSource client changes', () => {
  let source: LocalSource;
  let now: string;
  const find = async (id = ORDER) =>
    (await source.getSnapshot()).bookings.find((b) => b.id === id)!;

  beforeEach(async () => {
    now = '2026-12-25T12:00:00.000Z';
    const map = new Map<string, string>();
    source = new LocalSource({
      storage: {
        getItem: (k) => map.get(k) ?? null,
        setItem: (k, v) => void map.set(k, v),
        removeItem: (k) => void map.delete(k),
      },
      now: () => now,
    });
    await source.signIn({ role: 'owner', watchmakerId: null });
    return () => source.dispose();
  });

  it('moves the booking, recomputes completion and keeps price and watchmaker', async () => {
    const before = await find();
    const snap = await source.getSnapshot();
    const minutes = snap.bookingItems.filter((i) => i.bookingId === ORDER).reduce((s, i) => s + i.minutes, 0);
    const [slot] = listRescheduleSlots(CATALOG, before, minutes, snap.bookings, '2026-12-29', now);
    const after = await source.rescheduleBooking(ORDER, slot.startsAt);
    expect(after).toEqual({
      ...before,
      startsAt: '2026-12-29T10:00:00.000Z',
      endsAt: slot.endsAt,
      rescheduledFrom: before.startsAt,
    });
  });

  it('offers times that overlap only the booking itself, but not its current start', async () => {
    const booking = await find();
    const { bookings } = await source.getSnapshot();
    const starts = listRescheduleSlots(CATALOG, booking, 175, bookings, '2026-12-28', now).map((s) => s.startsAt.slice(11, 13));
    expect(starts).toEqual(['11', '12', '13', '14', '15', '16', '17']);
  });

  it('rejects taken, past, unchanged and off-hours times', async () => {
    await expect(source.rescheduleBooking(ORDER, '2026-12-25T13:00:00.000Z')).rejects.toMatchObject({ code: 'slot_taken' });
    const { startsAt } = await find();
    for (const bad of ['2026-12-25T10:00:00.000Z', startsAt, '2026-12-29T18:00:00.000Z', '2026-12-29T10:30:00.000Z', 'soon']) {
      await expect(source.rescheduleBooking(ORDER, bad)).rejects.toMatchObject({ code: 'validation' });
    }
    expect((await find()).startsAt).toBe(startsAt);
  });

  it('lets the workshop move an overdue order, which the client no longer can', async () => {
    const before = await find();
    now = '2027-01-04T12:00:00.000Z';
    await expect(source.rescheduleBooking(ORDER, '2027-01-05T10:00:00.000Z')).rejects.toMatchObject({ code: 'validation' });
    const after = await source.moveOrder(ORDER, '2027-01-05T10:00:00.000Z', 'claire');
    expect(after).toMatchObject({ watchmakerId: 'claire', total: before.total, rescheduledFrom: null });
    const events = (await source.getSnapshot()).orderEvents.filter((e) => e.bookingId === ORDER).slice(-2);
    expect(events.map((e) => [e.kind, e.actor])).toEqual([
      ['order.rescheduled', 'workshop'],
      ['order.reassigned', 'workshop'],
    ]);
  });

  it('offers the current time only with another watchmaker', async () => {
    const booking = await find();
    const { bookings } = await source.getSnapshot();
    const starts = (who?: string) =>
      listRescheduleSlots(CATALOG, booking, 175, bookings, '2026-12-28', now, who).map((s) => s.startsAt);
    expect(starts()).not.toContain(booking.startsAt);
    expect(starts('marco')).toContain(booking.startsAt);
  });

  it('cancels, frees the time and is final', async () => {
    const { startsAt } = await find();
    expect(await source.cancelBooking(ORDER)).toMatchObject({ status: 'cancelled', cancelledByClient: true });
    const slots = await source.getSlots({ dateUtc: startsAt.slice(0, 10), durationMinutes: 60, watchmakerId: 'henrik' });
    expect(slots.map((s) => s.startsAt)).toContain(startsAt);
    await expect(source.cancelBooking(ORDER)).rejects.toMatchObject({ code: 'validation' });
  });

  it('closes once the watch is on the bench or the start has passed', async () => {
    await expect(source.cancelBooking('bk-1037')).rejects.toMatchObject({ code: 'validation' });
    now = '2026-12-28T10:00:00.000Z';
    await expect(source.cancelBooking(ORDER)).rejects.toMatchObject({ code: 'validation' });
    expect(await find()).toMatchObject({ status: 'received', cancelledByClient: false });
  });
});

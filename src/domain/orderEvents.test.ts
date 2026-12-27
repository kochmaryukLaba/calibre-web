import { describe, expect, it } from 'vitest';
import { LocalSource } from '../data/LocalSource.ts';
import { describeOrderEvent } from './orderEvents.ts';

const NOW = '2026-12-28T09:00:00.000Z';

function setup() {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  const open = () => new LocalSource({ storage, now: () => NOW, channelName: 'order-events-test' });
  return { store, open };
}

const input = {
  watchClass: 'dress' as const,
  items: [{ serviceId: 'regulation', zoneId: 'movement' as const }],
  watchmakerId: 'any',
  startsAt: '2027-01-11T10:00:00.000Z',
  handoffMode: 'studio' as const,
  clientName: 'Nora Lane',
  clientPhone: '+1 (212) 555-0107',
  watchBrand: 'Delaurine',
  watchModel: 'Carré',
  watchReference: '',
};

describe('order history in local mode', () => {
  it('records the same events as the database', async () => {
    const source = setup().open();
    await source.signIn({ role: 'owner', watchmakerId: null });
    const order = await source.createBooking(input);
    const reading = [{ stage: 'before' as const, rateSpd: -8.2, amplitudeDeg: 250, beatErrorMs: 0.9, waterAtm: 3 }];
    const marks = [{ x: 0.4, y: 0.2, kind: 'scratch' as const, note: 'Lug' }];
    await source.rescheduleBooking(order.id, '2027-01-12T11:00:00.000Z');
    await source.setStatus(order.id, 'diagnostics');
    for (let i = 0; i < 2; i++) {
      await source.saveIntakeMarks(order.id, marks);
      await source.saveTimingReadings(order.id, reading);
      await source.updateOrder(order.id, { discountPct: 10 });
    }
    const request = await source.proposeWork(order.id, { serviceId: 'crystal_replace', zoneId: 'crystal', note: 'Chipped' });
    await source.decideWork(request.id, 'declined');

    const { orderEvents } = await source.getSnapshot();
    expect(orderEvents.filter((e) => e.bookingId === order.id).map((e) => `${e.kind} ${e.actor}`)).toEqual([
      'order.created client',
      'order.rescheduled client',
      'order.status_changed workshop',
      'intake.recorded workshop',
      'timing.recorded workshop',
      'order.updated workshop',
      'work.proposed workshop',
      'work.declined client',
    ]);
    expect(new Set(orderEvents.map((e) => e.id)).size).toBe(orderEvents.length);
  });

  it('attributes a cancellation to the client', async () => {
    const source = setup().open();
    const order = await source.createBooking(input);
    await source.cancelBooking(order.id);
    const last = (await source.getSnapshot()).orderEvents.at(-1);
    expect(last).toMatchObject({ actor: 'client', data: { to: 'cancelled' } });
    expect(last && describeOrderEvent(last)).toBe('Order cancelled');
  });

  it('gives sessions saved by an earlier version a history, never dated in the future', async () => {
    const { store, open } = setup();
    await open().getSnapshot();
    const [key, raw] = [...store][0];
    const saved = JSON.parse(raw);
    delete saved.snapshot.orderEvents;
    store.set(key, JSON.stringify(saved));

    const { orderEvents, bookings } = await open().getSnapshot();
    expect(orderEvents.filter((e) => e.kind === 'order.created')).toHaveLength(bookings.length);
    expect(orderEvents.every((e) => Date.parse(e.createdAt) <= Date.parse(NOW))).toBe(true);
    for (const event of orderEvents) expect(describeOrderEvent(event)).not.toMatch(/undefined|NaN/);
  });

  it('accepts only studio slots', async () => {
    await expect(setup().open().createBooking({ ...input, startsAt: '2027-01-11T03:17:00.000Z' }))
      .rejects.toMatchObject({ code: 'validation' });
  });
});

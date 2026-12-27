import { beforeEach, describe, expect, it } from 'vitest';
import { LocalSource, type StorageLike } from './LocalSource.ts';

const KEY = 'work_test';
const NOW = '2026-12-25T12:00:00.000Z';
const SEEDED = 'bk-1035-work-1';

function memory(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

describe('LocalSource additional work', () => {
  let storage: StorageLike;
  let source: LocalSource;

  const order = async (id: string) => {
    const snap = await source.getSnapshot();
    return {
      booking: snap.bookings.find((b) => b.id === id)!,
      items: snap.bookingItems.filter((i) => i.bookingId === id),
      requests: snap.workRequests.filter((r) => r.bookingId === id),
    };
  };

  beforeEach(async () => {
    storage = memory();
    source = new LocalSource({ storage, storageKey: KEY, now: () => NOW });
    await source.signIn({ role: 'owner', watchmakerId: null });
    return () => source.dispose();
  });

  it('approval adds the item and recalculates price and completion', async () => {
    const updated = await source.decideWork(SEEDED, 'approved');
    expect(updated.total).toBe(830 + 260);
    expect(updated.endsAt).toBe('2026-12-25T19:00:00.000Z');
    const { items, requests } = await order('bk-1035');
    expect(items.map((i) => i.serviceId)).toContain('crystal_replace');
    expect(items.reduce((s, i) => s + i.price, 0)).toBe(updated.subtotal);
    expect(requests[0]).toMatchObject({ status: 'approved', decidedAt: NOW });
  });

  it('declining leaves the order untouched, and an answer is final', async () => {
    const before = await order('bk-1035');
    await source.decideWork(SEEDED, 'declined');
    const after = await order('bk-1035');
    expect(after.booking).toEqual(before.booking);
    expect(after.items).toEqual(before.items);
    await expect(source.decideWork(SEEDED, 'approved')).rejects.toMatchObject({ code: 'validation' });
    await expect(source.withdrawWork(SEEDED)).rejects.toMatchObject({ code: 'validation' });
  });

  it('prices a proposal from the catalog and applies the order discount', async () => {
    const request = await source.proposeWork('bk-1036', {
      serviceId: 'crystal_replace',
      zoneId: 'crystal',
      note: '  Chip under the bezel lip ',
    });
    expect(request).toMatchObject({ price: 180, minutes: 60, status: 'pending', note: 'Chip under the bezel lip' });
    const updated = await source.decideWork(request.id, 'approved');
    expect(updated.total).toBe(698);
  });

  it('rejects duplicates, empty findings, unknown orders and closed orders', async () => {
    const crystal = { serviceId: 'crystal_replace', zoneId: 'crystal' as const, note: 'x' };
    const code = (c: string) => ({ code: c });
    await expect(source.proposeWork('bk-1035', crystal)).rejects.toMatchObject(code('validation'));
    await expect(source.proposeWork('bk-1035', { serviceId: 'overhaul', zoneId: 'movement', note: 'x' })).rejects.toMatchObject(code('validation'));
    await expect(source.proposeWork('bk-1036', { ...crystal, note: '  ' })).rejects.toMatchObject(code('validation'));
    await expect(source.proposeWork('bk-1036', { ...crystal, note: 'x'.repeat(281) })).rejects.toMatchObject(code('validation'));
    await expect(source.proposeWork('nope', crystal)).rejects.toMatchObject(code('not_found'));
    await expect(source.proposeWork('bk-1038', crystal)).rejects.toMatchObject(code('validation'));
  });

  it('never lets extra work overlap the next appointment', async () => {
    // CS-1037 (Kenji) ends tomorrow at 12:35
    const book = (startsAt: string) =>
      source.createBooking({
        watchClass: 'dress',
        items: [{ serviceId: 'ultrasonic', zoneId: null }],
        watchmakerId: 'kenji',
        startsAt,
        handoffMode: 'studio',
        clientName: 'Next Client',
        clientPhone: '+1 (212) 555-0101',
        watchBrand: 'Delaurine',
        watchModel: 'Carré',
        watchReference: '',
      });
    const request = await source.proposeWork('bk-1037', { serviceId: 'crystal_replace', zoneId: 'crystal', note: 'Cracked' });
    await book('2026-12-26T13:00:00.000Z');
    const before = await order('bk-1037');
    await expect(source.decideWork(request.id, 'approved')).rejects.toMatchObject({ code: 'slot_taken' });
    expect(await order('bk-1037')).toEqual(before);
    await expect(
      source.proposeWork('bk-1037', { serviceId: 'case_polish', zoneId: 'case_bracelet', note: 'Dent' }),
    ).rejects.toMatchObject({ code: 'slot_taken' });
  });

  it('holds back "ready" until the owner answers and withdraws on cancellation', async () => {
    await expect(source.setStatus('bk-1035', 'ready')).rejects.toMatchObject({ code: 'validation' });
    await source.setStatus('bk-1035', 'cancelled');
    expect((await order('bk-1035')).requests[0].status).toBe('withdrawn');
  });

  it('lets the workshop withdraw a request and finish the order', async () => {
    await source.withdrawWork(SEEDED);
    expect((await source.setStatus('bk-1035', 'ready')).status).toBe('ready');
  });

  it('keeps sessions saved before this feature', async () => {
    await source.updateOrder('bk-1035', { notes: 'kept' });
    const payload = JSON.parse(storage.getItem(KEY)!);
    delete payload.snapshot.workRequests;
    storage.setItem(KEY, JSON.stringify(payload));
    const { booking, requests } = await order('bk-1035');
    expect(booking.notes).toBe('kept');
    expect(requests).toEqual([]);
  });
});

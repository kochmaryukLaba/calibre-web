import { describe, expect, it } from 'vitest';
import { CATALOG } from './catalog.ts';
import { LocalSource, type StorageLike } from './LocalSource.ts';
import { createDemoSnapshot } from './seed.ts';
import { intervalsOverlap } from '../domain/schedule.ts';
import { DataSourceError } from '../domain/types.ts';

class TestStorage implements StorageLike {
  private readonly store = new Map<string, string>();
  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
}

describe('Demo seeds & LocalSource', () => {
  it('generates demo seed data with zero overlapping non-cancelled slots per watchmaker', () => {
    const snapshot = createDemoSnapshot(CATALOG, '2026-12-25T12:00:00.000Z');
    const activeBookings = snapshot.bookings.filter((b) => b.status !== 'cancelled');

    for (let i = 0; i < activeBookings.length; i++) {
      for (let j = i + 1; j < activeBookings.length; j++) {
        const a = activeBookings[i];
        const b = activeBookings[j];
        if (a.watchmakerId !== b.watchmakerId) continue;
        expect(
          intervalsOverlap(a.startsAt, a.endsAt, b.startsAt, b.endsAt),
          `Seed bookings ${a.number} and ${b.number} overlap for ${a.watchmakerId}`,
        ).toBe(false);
      }
    }
  });

  it('generates an 8-char pairCode without ambiguous I, L, O, U characters', () => {
    for (let i = 0; i < 20; i++) {
      const snapshot = createDemoSnapshot(CATALOG, '2026-12-25T12:00:00.000Z');
      expect(snapshot.session.pairCode).toMatch(/^[A-HJ-KM-NP-TV-Z2-9]{8}$/);
    }
  });

  it('automatically reseeds when localStorage contains corrupted data', async () => {
    const storage = new TestStorage();
    storage.setItem('test_key', '{not-valid-json');

    const source = new LocalSource({
      storage,
      storageKey: 'test_key',
      now: () => '2026-12-25T12:00:00.000Z',
    });

    const snapshot = await source.getSnapshot();
    expect(snapshot.bookings.length).toBeGreaterThan(5);
    expect(snapshot.session.pairCode).toHaveLength(8);
    source.dispose();
  });

  it('creates bookings, rejects overlapping slots, updates status/discount, and resets demo', async () => {
    const storage = new TestStorage();
    const source = new LocalSource({
      storage,
      storageKey: 'test_key',
      now: () => '2026-12-25T09:00:00.000Z',
    });

    const created = await source.createBooking({
      watchClass: 'chronograph',
      items: [
        { serviceId: 'overhaul', zoneId: 'movement' },
        { serviceId: 'pressure_test', zoneId: null },
        { serviceId: 'ultrasonic', zoneId: null },
      ],
      watchmakerId: 'henrik',
      startsAt: '2026-12-29T14:00:00.000Z',
      handoffMode: 'studio',
      clientName: 'Liam Sterling',
      clientPhone: '+1 (415) 555-0199',
      watchBrand: 'Aldermoor',
      watchModel: 'Orbit',
      watchReference: 'AO.4210',
      notes: 'Demo booking test',
    });

    expect(created.number).toBe('CS-1041');
    expect(created.total).toBe(830);
    expect(created.endsAt).toBe('2026-12-30T12:35:00.000Z');

    // Overlapping booking for same watchmaker must fail with slot_taken
    await expect(
      source.createBooking({
        watchClass: 'dress',
        items: [{ serviceId: 'ultrasonic', zoneId: null }],
        watchmakerId: 'henrik',
        startsAt: '2026-12-29T15:00:00.000Z',
        handoffMode: 'courier',
        clientName: 'Jane Doe',
        clientPhone: '+1 (212) 555-0101',
        watchBrand: 'Delaurine',
        watchModel: 'Carré',
        watchReference: 'WSTA0041',
      }),
    ).rejects.toMatchObject({ code: 'slot_taken' } satisfies Partial<DataSourceError>);

    // Status transition sets and clears deliveredAt
    await source.signIn({ role: 'owner', watchmakerId: null });
    const delivered = await source.setStatus(created.id, 'delivered');
    expect(delivered.status).toBe('delivered');
    expect(delivered.deliveredAt).toBe('2026-12-25T09:00:00.000Z');

    const reopened = await source.setStatus(created.id, 'ready');
    expect(reopened.deliveredAt).toBeNull();

    // Update discount
    const discounted = await source.updateOrder(created.id, {
      discountPct: 10,
      notes: 'Updated note',
    });
    expect(discounted.discountPct).toBe(10);
    expect(discounted.total).toBe(747);
    expect(discounted.notes).toBe('Updated note');

    // Reset restores initial seed count
    const resetSnap = await source.resetDemo();
    expect(resetSnap.bookings.some((b) => b.id === created.id)).toBe(false);
    expect(resetSnap.session.nextNumber).toBe(1041);

    source.dispose();
  });
});

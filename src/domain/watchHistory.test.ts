import { describe, expect, it } from 'vitest';
import { CATALOG } from '../data/catalog.ts';
import { LocalSource } from '../data/LocalSource.ts';
import { createDemoSnapshot } from '../data/seed.ts';
import { buildOrderViews } from './orderView.ts';
import { addMonthsUtc, findWatchHistories, isValidSerial } from './watchHistory.ts';

const NOW = '2026-12-26T12:00:00.000Z';
const seeded = () => createDemoSnapshot(CATALOG, NOW);
const find = (snap = seeded(), serial = 'dx77412905') =>
  findWatchHistories(buildOrderViews(snap, CATALOG), serial, NOW);

describe('watch history', () => {
  it('collects all visits of one watch, however the serial is typed', () => {
    for (const typed of ['DX-7741 2905', 'dx 7741-2905', 'dx77412905']) {
      const [history, ...rest] = find(undefined, typed);
      expect(rest).toEqual([]);
      expect(history.visits.map((v) => v.number)).toEqual(['CS-1035', 'CS-0768', 'CS-0412']);
      expect(history.ratePoints.map((p) => p.rateSpd)).toEqual([-24.6, 1.4, -9.8, 0.8, -18.4]);
    }
    expect(find(undefined, 'nope')).toEqual([]);
    expect(find(undefined, ' - ')).toEqual([]);
  });

  it('shows work in progress first, then counts from the last delivered service', () => {
    const snap = seeded();
    expect(find(snap)[0].fullService).toEqual({ state: 'in_progress', orderNumber: 'CS-1035', lastAt: '2021-12-16T16:00:00.000Z' });

    snap.bookings.find((b) => b.number === 'CS-1035')!.status = 'cancelled';
    const past = find(snap)[0];
    expect(past.fullService).toEqual({
      state: 'due',
      lastAt: '2021-12-16T16:00:00.000Z',
      dueAt: '2026-12-16T16:00:00.000Z',
    });

    const current = snap.bookings.find((b) => b.number === 'CS-1035')!;
    current.status = 'delivered';
    current.deliveredAt = '2026-12-26T11:00:00.000Z';
    expect(find(snap)[0]).toMatchObject({
      fullService: { state: 'planned', dueAt: '2031-12-26T11:00:00.000Z' },
      waterTest: { state: 'planned', dueAt: '2027-12-26T11:00:00.000Z' },
    });
  });

  it('never invents a date for work that was not done here', () => {
    // CS-1037 and the cancelled CS-1034: no overhaul on record
    const [tudor] = find(undefined, 'DX-5526 0917');
    expect(tudor.visits).toHaveLength(1);
    expect(tudor.fullService).toEqual({ state: 'none' });
  });

  it('keeps equal serials of different makers apart', () => {
    const snap = seeded();
    snap.watches.find((w) => w.brand === 'Kestrane')!.serial = 'DX 7741 2905';
    expect(find(snap).map((h) => h.brand).sort()).toEqual(['Aldermoor', 'Kestrane']);
  });

  it('adds months without skipping short ones', () => {
    expect(addMonthsUtc('2024-02-29T10:00:00.000Z', 12)).toBe('2025-02-28T10:00:00.000Z');
    expect(addMonthsUtc('2026-11-30T10:00:00.000Z', 3)).toBe('2027-02-28T10:00:00.000Z');
  });

  it('checks serial numbers', () => {
    expect(['', '  ', 'A-1 2'].map(isValidSerial)).toEqual([true, true, true]);
    expect(['A1', '--', 'x'.repeat(25)].map(isValidSerial)).toEqual([false, false, false]);
  });

  it('saves serials through LocalSource and keeps older sessions', async () => {
    const map = new Map<string, string>();
    const source = new LocalSource({
      storage: { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) },
      storageKey: 'k',
      now: () => NOW,
    });
    const kestrane = async () => (await source.getSnapshot()).watches.find((w) => w.brand === 'Kestrane')!;
    await source.signIn({ role: 'owner', watchmakerId: null });
    await source.setWatchSerial('bk-1040', ' ZN 100-7 ');
    expect((await kestrane()).serial).toBe('ZN 100-7');
    await expect(source.setWatchSerial('bk-1040', '?')).rejects.toMatchObject({ code: 'validation' });
    await expect(source.setWatchSerial('nope', 'ABC')).rejects.toMatchObject({ code: 'not_found' });

    const payload = JSON.parse(map.get('k')!);
    for (const watch of payload.snapshot.watches) delete watch.serial;
    map.set('k', JSON.stringify(payload));
    expect((await kestrane()).serial).toBe('');
    source.dispose();
  });
});

import { describe, expect, it } from 'vitest';
import { REBOOK_WITH_CONTACTS, dueWork, rebookPath, wantsContacts } from './rebook.ts';
import type { ServiceDue } from './watchHistory.ts';

const date = '2026-01-01T10:00:00.000Z';
const due: ServiceDue = { state: 'due', lastAt: date, dueAt: date };
const planned: ServiceDue = { state: 'planned', lastAt: date, dueAt: date };

describe('booking again', () => {
  it('points at the earlier order and keeps its work by default', () => {
    expect(rebookPath({ number: 'CS-1035' })).toBe('/book?again=CS-1035');
  });

  it('asks only for the work that is due', () => {
    expect(dueWork({ fullService: planned, waterTest: due })).toEqual([
      { serviceId: 'pressure_test', zoneId: null },
    ]);
    expect(dueWork({ fullService: { state: 'none' }, waterTest: planned })).toEqual([]);
    const both = rebookPath({ number: 'CS-1035' }, dueWork({ fullService: due, waterTest: due }));
    expect(new URLSearchParams(both.split('?')[1]).get('services')).toBe('overhaul:movement,pressure_test');
  });

  it('fills in the owner only for links that say so', () => {
    expect(wantsContacts(REBOOK_WITH_CONTACTS)).toBe(true);
    expect(wantsContacts(null)).toBe(false);
    expect(wantsContacts({ key: 'x' })).toBe(false);
  });
});

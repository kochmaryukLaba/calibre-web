import { describe, expect, it } from 'vitest';
import { buildVisitCalendar } from './calendar.ts';
import type { OrderView } from './types.ts';

const order = {
  id: 'bk-1',
  number: 'CS-1041',
  createdAt: '2026-12-27T09:00:00.000Z',
  startsAt: '2026-12-29T17:00:00.000Z',
  endsAt: '2026-12-30T15:50:00.000Z',
  handoffMode: 'studio',
  watch: { brand: 'Müller; Söhne, Genève', model: 'Répétition à minutes très longue édition' },
} as OrderView;
const url = 'https://example.test/track?order=CS-1041&demo=9ZC399FD';
const now = Date.parse('2026-12-27T12:00:00.000Z');
const file = (over: Partial<OrderView> = {}, at = now) =>
  buildVisitCalendar({ ...order, ...over }, url, at);
const lines = (text: string) => text.replace(/\r\n /g, '').split('\r\n');

describe('buildVisitCalendar', () => {
  it('writes the handover in UTC', () => {
    expect(lines(file())).toEqual(
      expect.arrayContaining(['DTSTART:20261229T170000Z', 'DTEND:20261229T173000Z', `URL:${url}`]),
    );
  });

  it('escapes text and keeps every line within 75 bytes', () => {
    const text = file();
    expect(text).toContain('Müller\\; Söhne\\, Genève');
    for (const line of text.split('\r\n')) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(text.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('updates the same event after a move', () => {
    const pick = (text: string, name: string) => lines(text).find((l) => l.startsWith(name))!;
    const moved = file({ startsAt: '2027-01-04T10:00:00.000Z' }, now + 60_000);
    expect(pick(moved, 'UID')).toBe(pick(file(), 'UID'));
    expect(Number(pick(moved, 'SEQUENCE').slice(9))).toBeGreaterThan(Number(pick(file(), 'SEQUENCE').slice(9)));
  });

  it('names the courier when the watch is collected', () => {
    expect(lines(file({ handoffMode: 'courier' })).find((l) => l.startsWith('SUMMARY'))).toMatch(/^SUMMARY:Courier collects/);
  });
});

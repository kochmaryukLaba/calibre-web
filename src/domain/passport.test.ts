import { describe, expect, it } from 'vitest';
import { meetsTimingTarget, warrantyUntil } from './passport.ts';

describe('meetsTimingTarget', () => {
  it('accepts the edges of -4/+6 and nothing beyond them', () => {
    const at = (rateSpd: number) => meetsTimingTarget({ rateSpd, beatErrorMs: 0.1 });
    expect([-4.1, -4, 0, 6, 6.1].map(at)).toEqual([false, true, true, true, false]);
  });

  it('rejects a beat error above 0.6 ms', () => {
    expect(meetsTimingTarget({ rateSpd: 1, beatErrorMs: 0.6 })).toBe(true);
    expect(meetsTimingTarget({ rateSpd: 1, beatErrorMs: 0.7 })).toBe(false);
  });
});

describe('warrantyUntil', () => {
  it('runs 24 calendar months from delivery', () => {
    expect(
      warrantyUntil({ status: 'delivered', deliveredAt: '2026-12-23T12:00:00.000Z' }),
    ).toBe('2028-12-23T12:00:00.000Z');
  });

  it('ends on the last day of a shorter month', () => {
    expect(
      warrantyUntil({ status: 'delivered', deliveredAt: '2028-02-29T09:00:00.000Z' }),
    ).toBe('2030-02-28T09:00:00.000Z');
  });

  it('does not exist before delivery', () => {
    expect(warrantyUntil({ status: 'in_service', deliveredAt: null })).toBeNull();
    expect(warrantyUntil({ status: 'cancelled', deliveredAt: null })).toBeNull();
  });
});

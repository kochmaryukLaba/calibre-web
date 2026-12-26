import { describe, expect, it } from 'vitest';
import { changedTimingReadings, isRateWithinTarget } from './timingDraft.ts';

const empty = { rateSpd: '', amplitudeDeg: '', beatErrorMs: '', waterAtm: '' };
const before = { rateSpd: '-18.4', amplitudeDeg: '232', beatErrorMs: '1.8', waterAtm: '5' };
const savedBefore = {
  stage: 'before' as const,
  rateSpd: -18.4,
  amplitudeDeg: 232,
  beatErrorMs: 1.8,
  waterAtm: 5,
};

describe('changedTimingReadings', () => {
  it('does not record a test that never happened', () => {
    expect(changedTimingReadings([], { before, after: empty })).toEqual({
      readings: [savedBefore],
      incomplete: null,
    });
  });

  it('leaves saved, unchanged readings alone', () => {
    expect(changedTimingReadings([savedBefore], { before, after: empty }).readings).toEqual([]);
  });

  it('reports a half-filled row and saves nothing', () => {
    const after = { ...empty, rateSpd: '0' };
    expect(changedTimingReadings([], { before, after })).toEqual({
      readings: [],
      incomplete: 'after',
    });
  });

  it('accepts zero as a real reading', () => {
    const after = { rateSpd: '0', amplitudeDeg: '290', beatErrorMs: '0', waterAtm: '0' };
    expect(changedTimingReadings([savedBefore], { before, after }).readings).toEqual([
      { stage: 'after', rateSpd: 0, amplitudeDeg: 290, beatErrorMs: 0, waterAtm: 0 },
    ]);
  });
});

it('uses the passport target for the daily rate', () => {
  expect([-4.1, -4, 6, 6.1].map(isRateWithinTarget)).toEqual([false, true, true, false]);
});

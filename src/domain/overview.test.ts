import { describe, expect, it } from 'vitest';
import {
  attentionList,
  meanDeviation,
  moneyTicks,
  nextDropOffs,
  runningRevenue,
  stageSummary,
  timingResults,
  weeklyRevenue,
} from './overview.ts';
import { ACTIVE_STATUSES, type OrderView } from './types.ts';

const now = Date.parse('2026-12-27T12:00:00.000Z');
const order = (id: string, over: Record<string, unknown> = {}) =>
  ({
    id,
    status: 'in_service',
    startsAt: '2026-12-26T10:00:00.000Z',
    endsAt: '2026-12-28T15:00:00.000Z',
    total: 100,
    workRequests: [],
    timingReadings: [],
    ...over,
  }) as unknown as OrderView;

describe('runningRevenue', () => {
  const day = (date: string, revenue: number) => ({ date, revenue, count: revenue ? 1 : 0 });

  it('adds up the days', () => {
    const points = runningRevenue({
      revenue30d: 500,
      dailyRevenue30d: [day('a', 0), day('b', 200), day('c', 0), day('d', 300)],
    });
    expect(points.map((p) => p.total)).toEqual([0, 200, 200, 500]);
  });

  it('starts from what was delivered before the first full day', () => {
    const points = runningRevenue({
      revenue30d: 500,
      dailyRevenue30d: [day('a', 0), day('b', 200)],
    });
    expect(points.map((p) => p.total)).toEqual([300, 500]);
  });
});

describe('attentionList', () => {
  it('puts overdue work first and the longest overdue on top', () => {
    const list = attentionList(
      [
        order('calm'),
        order('ready', { status: 'ready' }),
        order('late', { endsAt: '2026-12-27T11:00:00.000Z' }),
        order('later', { endsAt: '2026-12-26T11:00:00.000Z' }),
        order('asked', { workRequests: [{ status: 'pending' }] }),
      ],
      now,
    );
    expect(list.map((i) => i.order.id)).toEqual(['later', 'late', 'asked', 'ready']);
  });
});

describe('weeklyRevenue', () => {
  it('puts deliveries into weeks that end today', () => {
    const sold = (deliveredAt: string | null, total: number, status = 'delivered') =>
      order(`${deliveredAt}`, { deliveredAt, total, status });
    const weeks = weeklyRevenue(
      [
        sold('2026-12-27T09:00:00.000Z', 100),
        sold('2026-12-21T00:00:00.000Z', 50),
        sold('2026-12-20T23:59:00.000Z', 30),
        sold('2026-12-13T23:59:00.000Z', 999),
        sold(null, 999, 'ready'),
      ],
      now,
      2,
    );
    expect(weeks).toEqual([
      { from: '2026-12-14', revenue: 30, count: 1 },
      { from: '2026-12-21', revenue: 150, count: 2 },
    ]);
  });
});

describe('moneyTicks', () => {
  it('uses round steps that reach the highest value', () => {
    expect(moneyTicks(2752)).toEqual([0, 1000, 2000, 3000]);
    expect(moneyTicks(1000)).toEqual([0, 250, 500, 750, 1000]);
    expect(moneyTicks(0)).toEqual([0, 25, 50, 75, 100]);
  });
});

describe('nextDropOffs', () => {
  it('lists future arrivals that are not in the attention list', () => {
    const received = (id: string, startsAt: string) =>
      order(id, { status: 'received', startsAt, endsAt: '2027-01-05T15:00:00.000Z' });
    const list = nextDropOffs(
      [
        received('later', '2026-12-30T10:00:00.000Z'),
        received('today', '2026-12-27T15:00:00.000Z'),
        received('soon', '2026-12-28T10:00:00.000Z'),
        order('started', { startsAt: '2026-12-28T10:00:00.000Z' }),
      ],
      now,
    );
    expect(list.map((o) => o.id)).toEqual(['soon', 'later']);
  });
});

describe('stageSummary', () => {
  it('lists every active stage and leaves out finished orders', () => {
    const stages = stageSummary([
      order('a'),
      order('b', { total: 50 }),
      order('c', { status: 'delivered' }),
      order('d', { status: 'cancelled' }),
    ]);
    expect(stages.map((s) => s.status)).toEqual([...ACTIVE_STATUSES]);
    expect(stages.find((s) => s.status === 'in_service')).toMatchObject({ count: 2, value: 150 });
    expect(stages.reduce((sum, s) => sum + s.count, 0)).toBe(2);
  });
});

describe('timingResults', () => {
  const readings = (before: number, after: number | null, at: string) => [
    { stage: 'before', rateSpd: before, measuredAt: at },
    ...(after === null ? [] : [{ stage: 'after', rateSpd: after, measuredAt: at }]),
  ];

  it('needs both readings and shows the latest first', () => {
    const results = timingResults([
      order('old', { timingReadings: readings(-14, 1, '2026-12-01T10:00:00.000Z') }),
      order('half', { timingReadings: readings(-18, null, '2026-12-26T10:00:00.000Z') }),
      order('new', { timingReadings: readings(9, 0.4, '2026-12-20T10:00:00.000Z') }),
      order('gone', { status: 'cancelled', timingReadings: readings(9, 1, '2026-12-21T10:00:00.000Z') }),
    ]);
    expect(results.map((r) => [r.order.id, r.before, r.after])).toEqual([
      ['new', 9, 0.4],
      ['old', -14, 1],
    ]);
  });
});

describe('meanDeviation', () => {
  it('does not let fast and slow watches cancel out', () => {
    expect(meanDeviation([-10, 10])).toBe(10);
    expect(meanDeviation([0.6, 0.9])).toBe(0.8);
    expect(meanDeviation([])).toBe(0);
  });
});

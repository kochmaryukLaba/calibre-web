import { ATTENTION_KINDS, attentionKinds, type AttentionKind } from './attention.ts';
import type { WorkshopKpi } from './kpi.ts';
import { formatUtcDateKey } from './schedule.ts';
import { ACTIVE_STATUSES, type OrderStatus, type OrderView } from './types.ts';

export interface RevenuePoint {
  date: string;
  /** Delivered on this day */
  revenue: number;
  count: number;
  /** Everything delivered in the window up to and including this day */
  total: number;
}

/** Running total that always ends at the 30-day revenue. */
export function runningRevenue(
  kpi: Pick<WorkshopKpi, 'revenue30d' | 'dailyRevenue30d'>,
): RevenuePoint[] {
  const charted = kpi.dailyRevenue30d.reduce((sum, d) => sum + d.revenue, 0);
  // The window opens in the middle of a day that has no point of its own
  let total = kpi.revenue30d - charted;
  return kpi.dailyRevenue30d.map((day) => {
    total += day.revenue;
    return { ...day, total };
  });
}

export interface RevenueWeek {
  /** First of its seven days, YYYY-MM-DD */
  from: string;
  revenue: number;
  count: number;
}

/** Delivered revenue in seven-day steps, the last one ending today (UTC). */
export function weeklyRevenue(
  orders: readonly Pick<OrderView, 'status' | 'deliveredAt' | 'total'>[],
  nowMs: number,
  weekCount: number,
): RevenueWeek[] {
  const week = 7 * 86_400_000;
  const tomorrow = Date.parse(formatUtcDateKey(new Date(nowMs + 86_400_000)));
  const start = tomorrow - weekCount * week;
  const weeks = Array.from({ length: weekCount }, (_, i) => ({
    from: formatUtcDateKey(new Date(start + i * week)),
    revenue: 0,
    count: 0,
  }));
  for (const order of orders) {
    if (order.status !== 'delivered' || !order.deliveredAt) continue;
    const slot = weeks[Math.floor((Date.parse(order.deliveredAt) - start) / week)];
    if (!slot) continue;
    slot.revenue += order.total;
    slot.count += 1;
  }
  return weeks;
}

/** Round steps from zero up to at least the highest value. */
export function moneyTicks(highest: number): number[] {
  const rough = Math.max(highest, 100) / 4;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * size).find((s) => s >= rough)!;
  const count = Math.ceil(Math.max(highest, 100) / step);
  return Array.from({ length: count + 1 }, (_, i) => i * step);
}

export interface AttentionItem {
  order: OrderView;
  kinds: AttentionKind[];
}

/** Orders that need someone today, the most urgent reason first. */
export function attentionList(
  orders: readonly OrderView[],
  nowMs: number,
): AttentionItem[] {
  const rank = (kind: AttentionKind) => ATTENTION_KINDS.findIndex((k) => k.id === kind);
  return orders
    .map((order) => ({ order, kinds: attentionKinds(order, nowMs) }))
    .filter((item) => item.kinds.length > 0)
    .sort(
      (a, b) =>
        rank(a.kinds[0]) - rank(b.kinds[0]) ||
        Date.parse(a.order.endsAt) - Date.parse(b.order.endsAt),
    );
}

/** Watches still to arrive, the soonest first; today's are already in the attention list. */
export function nextDropOffs(orders: readonly OrderView[], nowMs: number): OrderView[] {
  return orders
    .filter(
      (o) =>
        o.status === 'received' &&
        Date.parse(o.startsAt) > nowMs &&
        attentionKinds(o, nowMs).length === 0,
    )
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}

export interface StageSummary {
  status: OrderStatus;
  count: number;
  value: number;
}

export function stageSummary(orders: readonly OrderView[]): StageSummary[] {
  return ACTIVE_STATUSES.map((status) => {
    const own = orders.filter((o) => o.status === status);
    return {
      status,
      count: own.length,
      value: own.reduce((sum, o) => sum + o.total, 0),
    };
  });
}

export interface TimingResult {
  order: OrderView;
  before: number;
  after: number;
}

/** Orders measured both before and after the work, the latest first. */
export function timingResults(orders: readonly OrderView[]): TimingResult[] {
  return orders
    .flatMap((order) => {
      const before = order.timingReadings.find((r) => r.stage === 'before');
      const after = order.timingReadings.find((r) => r.stage === 'after');
      return order.status !== 'cancelled' && before && after
        ? [{ order, before: before.rateSpd, after: after.rateSpd, at: after.measuredAt }]
        : [];
    })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .map(({ order, before, after }) => ({ order, before, after }));
}

/** Mean distance from perfect time in seconds a day, whichever way the watch runs. */
export function meanDeviation(rates: readonly number[]): number {
  if (rates.length === 0) return 0;
  const sum = rates.reduce((total, rate) => total + Math.abs(rate), 0);
  return Math.round((sum * 10) / rates.length) / 10;
}

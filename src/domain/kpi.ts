import {
  ACTIVE_STATUSES,
  BOARD_STATUSES,
  type Booking,
  type Catalog,
  type OrderStatus,
} from './types.ts';
import { calculateWorkingMinutesInWindow, formatUtcDateKey } from './schedule.ts';

const MS_PER_DAY = 86_400_000;

export interface DailyRevenuePoint {
  date: string;
  revenue: number;
  count: number;
}

export interface WorkshopKpi {
  revenue30d: number;
  deliveredCount30d: number;
  averageTicket30d: number;
  watchmakerLoad7dPct: number;
  bookedMinutes7d: number;
  availableMinutes7d: number;
  activeOrdersCount: number;
  dailyRevenue30d: DailyRevenuePoint[];
}

const CANCELLABLE_FROM: ReadonlySet<OrderStatus> = new Set([
  'received',
  'diagnostics',
  'in_service',
]);

export function canTransitionStatus(
  from: OrderStatus,
  to: OrderStatus,
): boolean {
  if (from === to) return true;
  if (from === 'cancelled') return false;
  if (to === 'cancelled') {
    return CANCELLABLE_FROM.has(from);
  }
  return BOARD_STATUSES.includes(from) && BOARD_STATUSES.includes(to);
}

export function calculateWorkshopKpi(
  catalog: Catalog,
  bookings: readonly Booking[],
  nowIso: string,
): WorkshopKpi {
  const nowMs = Date.parse(nowIso);
  const nowDate = new Date(nowMs);
  const todayUtcStart = Date.UTC(
    nowDate.getUTCFullYear(),
    nowDate.getUTCMonth(),
    nowDate.getUTCDate(),
  );

  // 30-day revenue window: [now - 30 days, now]
  const window30dStartMs = nowMs - 30 * MS_PER_DAY;
  let revenue30d = 0;
  let deliveredCount30d = 0;

  // Build 30 daily buckets ending today (UTC)
  const dailyMap = new Map<string, DailyRevenuePoint>();
  for (let i = 29; i >= 0; i--) {
    const key = formatUtcDateKey(new Date(todayUtcStart - i * MS_PER_DAY));
    dailyMap.set(key, { date: key, revenue: 0, count: 0 });
  }

  for (const booking of bookings) {
    if (booking.status !== 'delivered' || !booking.deliveredAt) continue;
    const deliveredMs = Date.parse(booking.deliveredAt);
    if (deliveredMs >= window30dStartMs && deliveredMs <= nowMs) {
      revenue30d += booking.total;
      deliveredCount30d += 1;
      const dayKey = formatUtcDateKey(new Date(deliveredMs));
      const point = dailyMap.get(dayKey);
      if (point) {
        point.revenue += booking.total;
        point.count += 1;
      }
    }
  }

  const averageTicket30d =
    deliveredCount30d > 0
      ? Math.floor((revenue30d + Math.floor(deliveredCount30d / 2)) / deliveredCount30d)
      : 0;

  // Watchmaker load (next 7 UTC days starting today 00:00 UTC)
  const loadWindowStartIso = new Date(todayUtcStart).toISOString();
  const loadWindowEndIso = new Date(todayUtcStart + 7 * MS_PER_DAY).toISOString();

  const dailyWorkMinutes =
    (catalog.studioHours.closeHourUtc - catalog.studioHours.openHourUtc) * 60;
  const availableMinutes7d =
    catalog.watchmakers.length * 7 * dailyWorkMinutes;

  let bookedMinutes7d = 0;
  for (const booking of bookings) {
    if (booking.status === 'cancelled') continue;
    bookedMinutes7d += calculateWorkingMinutesInWindow(
      booking.startsAt,
      booking.endsAt,
      loadWindowStartIso,
      loadWindowEndIso,
      catalog.studioHours,
    );
  }

  const watchmakerLoad7dPct =
    availableMinutes7d > 0
      ? Math.min(
          100,
          Math.floor((bookedMinutes7d * 100 + Math.floor(availableMinutes7d / 2)) / availableMinutes7d),
        )
      : 0;

  const activeSet = new Set<OrderStatus>(ACTIVE_STATUSES);
  const activeOrdersCount = bookings.filter((b) => activeSet.has(b.status)).length;

  return {
    revenue30d,
    deliveredCount30d,
    averageTicket30d,
    watchmakerLoad7dPct,
    bookedMinutes7d,
    availableMinutes7d,
    activeOrdersCount,
    dailyRevenue30d: Array.from(dailyMap.values()),
  };
}

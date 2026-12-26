import type { Catalog, OrderView, Watchmaker } from './types.ts';
import { calculateWorkingMinutesInWindow, formatUtcDateKey } from './schedule.ts';

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;

/** The part of one order that is worked on during one studio day. */
export interface BenchBlock {
  order: OrderView;
  startsAt: string;
  endsAt: string;
  minutes: number;
  /** Position inside the studio day, 0 = opening, 1 = closing */
  from: number;
  to: number;
  continuesFromPreviousDay: boolean;
  continuesNextDay: boolean;
}

export interface BenchDay {
  dateKey: string;
  blocks: BenchBlock[];
  bookedMinutes: number;
}

export interface BenchRow {
  watchmaker: Watchmaker;
  days: BenchDay[];
  bookedMinutes: number;
  availableMinutes: number;
  loadPct: number;
}

export interface BenchSchedule {
  dateKeys: string[];
  rows: BenchRow[];
}

/** Midnight UTC of a YYYY-MM-DD key, or null when it is not a real date. */
export function parseDateKey(key: string | null): number | null {
  if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const ms = Date.parse(`${key}T00:00:00.000Z`);
  return Number.isNaN(ms) || formatUtcDateKey(new Date(ms)) !== key ? null : ms;
}

export function shiftDateKey(key: string, days: number): string {
  const ms = parseDateKey(key);
  if (ms === null) throw new Error(`Invalid date: ${key}`);
  return formatUtcDateKey(new Date(ms + days * MS_PER_DAY));
}

/**
 * Bench plan of every watchmaker for `dayCount` UTC days from `fromDateKey`.
 * Uses the same working minutes as the Overview load, cancelled orders excluded.
 */
export function buildBenchSchedule(
  catalog: Catalog,
  orders: readonly OrderView[],
  fromDateKey: string,
  dayCount: number,
): BenchSchedule {
  const { studioHours, watchmakers } = catalog;
  const dayMinutes = (studioHours.closeHourUtc - studioHours.openHourUtc) * 60;
  const dateKeys = Array.from({ length: dayCount }, (_, i) =>
    shiftDateKey(fromDateKey, i),
  );

  const rows = watchmakers.map((watchmaker): BenchRow => {
    const own = orders
      .filter((o) => o.watchmakerId === watchmaker.id && o.status !== 'cancelled')
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));

    const days = dateKeys.map((dateKey): BenchDay => {
      const midnight = Date.parse(`${dateKey}T00:00:00.000Z`);
      const open = midnight + studioHours.openHourUtc * 60 * MS_PER_MINUTE;
      const close = midnight + studioHours.closeHourUtc * 60 * MS_PER_MINUTE;
      const blocks: BenchBlock[] = [];

      for (const order of own) {
        const minutes = calculateWorkingMinutesInWindow(
          order.startsAt,
          order.endsAt,
          new Date(open).toISOString(),
          new Date(close).toISOString(),
          studioHours,
        );
        if (minutes === 0) continue;
        const start = Math.max(open, Date.parse(order.startsAt));
        const end = Math.min(close, Date.parse(order.endsAt));
        blocks.push({
          order,
          startsAt: new Date(start).toISOString(),
          endsAt: new Date(end).toISOString(),
          minutes,
          from: (start - open) / (close - open),
          to: (end - open) / (close - open),
          continuesFromPreviousDay: Date.parse(order.startsAt) < open,
          continuesNextDay: Date.parse(order.endsAt) > close,
        });
      }

      return {
        dateKey,
        blocks,
        bookedMinutes: blocks.reduce((sum, b) => sum + b.minutes, 0),
      };
    });

    const bookedMinutes = days.reduce((sum, d) => sum + d.bookedMinutes, 0);
    const availableMinutes = dayMinutes * dayCount;
    return {
      watchmaker,
      days,
      bookedMinutes,
      availableMinutes,
      loadPct: Math.min(100, Math.round((bookedMinutes * 100) / availableMinutes)),
    };
  });

  return { dateKeys, rows };
}

import type { OrderView, TimingStage } from './types.ts';

/** Recommended months between services of the same kind */
export const FULL_SERVICE_MONTHS = 60;
export const WATER_TEST_MONTHS = 12;

export const SERIAL_MAX_INPUT = 40;

export function normalizeSerial(serial: string): string {
  return serial.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Empty means "not recorded"; anything else needs 3 to 24 letters or digits. */
export function isValidSerial(serial: string): boolean {
  if (serial.trim() === '') return true;
  const { length } = normalizeSerial(serial);
  return length >= 3 && length <= 24 && serial.trim().length <= SERIAL_MAX_INPUT;
}

export function addMonthsUtc(iso: string, months: number): string {
  const date = new Date(iso);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString();
}

export type ServiceDue =
  | { state: 'none' }
  | { state: 'in_progress'; orderNumber: string; lastAt: string | null }
  | { state: 'due' | 'planned'; lastAt: string; dueAt: string };

export interface RatePoint {
  at: string;
  rateSpd: number;
  stage: TimingStage;
  orderNumber: string;
}

export interface WatchHistory {
  key: string;
  brand: string;
  model: string;
  reference: string;
  serial: string;
  /** Newest first, cancelled orders left out */
  visits: OrderView[];
  /** Oldest first */
  ratePoints: RatePoint[];
  fullService: ServiceDue;
  waterTest: ServiceDue;
}

export function visitDate(visit: OrderView): string {
  return visit.deliveredAt ?? visit.startsAt;
}

function serviceDue(
  visits: readonly OrderView[],
  serviceId: string,
  months: number,
  nowIso: string,
): ServiceDue {
  const withService = visits.filter((v) =>
    v.items.some((i) => i.serviceId === serviceId),
  );
  const open = withService.find((v) => v.status !== 'delivered');
  const last = withService.find((v) => v.status === 'delivered');
  if (open) {
    return {
      state: 'in_progress',
      orderNumber: open.number,
      lastAt: last ? visitDate(last) : null,
    };
  }
  if (!last) return { state: 'none' };
  const lastAt = visitDate(last);
  const dueAt = addMonthsUtc(lastAt, months);
  return {
    state: Date.parse(dueAt) <= Date.parse(nowIso) ? 'due' : 'planned',
    lastAt,
    dueAt,
  };
}

/** Different makers may use the same number, so one serial can match several watches. */
export function findWatchHistories(
  orders: readonly OrderView[],
  serial: string,
  nowIso: string,
): WatchHistory[] {
  const wanted = normalizeSerial(serial);
  if (!wanted) return [];

  const groups = new Map<string, OrderView[]>();
  for (const order of orders) {
    if (order.status === 'cancelled') continue;
    if (normalizeSerial(order.watch.serial) !== wanted) continue;
    const key = `${order.watch.brand.trim().toLowerCase()}:${wanted}`;
    groups.set(key, [...(groups.get(key) ?? []), order]);
  }

  return Array.from(groups, ([key, group]) => {
    const visits = group.sort(
      (a, b) => Date.parse(visitDate(b)) - Date.parse(visitDate(a)),
    );
    const { brand, model, reference, serial: shown } = visits[0].watch;
    return {
      key,
      brand,
      model,
      reference,
      serial: shown,
      visits,
      ratePoints: visits
        .flatMap((v) =>
          v.timingReadings.map((r) => ({
            at: r.measuredAt,
            rateSpd: r.rateSpd,
            stage: r.stage,
            orderNumber: v.number,
          })),
        )
        .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
      fullService: serviceDue(visits, 'overhaul', FULL_SERVICE_MONTHS, nowIso),
      waterTest: serviceDue(visits, 'pressure_test', WATER_TEST_MONTHS, nowIso),
    };
  });
}

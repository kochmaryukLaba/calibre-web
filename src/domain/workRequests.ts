import { calculateDiscountedTotal, calculateLineItem, type PricedLineItem } from './price.ts';
import { computeEndsAt } from './schedule.ts';
import type {
  Booking,
  BookingItem,
  Catalog,
  OrderStatus,
  ServiceSelection,
  StudioHours,
  WatchClassId,
  WorkRequest,
  ZoneId,
} from './types.ts';

export const WORK_NOTE_MAX = 280;

/** Extra work can only be found while the watch is open on the bench. */
const PROPOSABLE_FROM: ReadonlySet<OrderStatus> = new Set([
  'diagnostics',
  'in_service',
  'timing_test',
]);

export function canProposeWork(status: OrderStatus): boolean {
  return PROPOSABLE_FROM.has(status);
}

/** An order cannot be finished while the owner still has a question to answer. */
export function isBlockedByPendingWork(
  next: OrderStatus,
  requests: readonly Pick<WorkRequest, 'status'>[],
): boolean {
  return (
    (next === 'ready' || next === 'delivered') &&
    requests.some((r) => r.status === 'pending')
  );
}

export function sameWork(
  a: { serviceId: string; zoneId: ZoneId | null },
  b: { serviceId: string; zoneId: ZoneId | null },
): boolean {
  return a.serviceId === b.serviceId && a.zoneId === b.zoneId;
}

/** Catalog work that is neither in the order nor already waiting for an answer. */
export function listProposableWork(
  catalog: Catalog,
  watchClass: WatchClassId,
  items: readonly BookingItem[],
  requests: readonly WorkRequest[],
): PricedLineItem[] {
  const taken = [...items, ...requests.filter((r) => r.status === 'pending')];
  return catalog.services
    .flatMap((service): ServiceSelection[] =>
      service.scope === 'watch'
        ? [{ serviceId: service.id, zoneId: null }]
        : service.zones.map((zoneId) => ({ serviceId: service.id, zoneId })),
    )
    .filter((option) => !taken.some((t) => sameWork(t, option)))
    .map((option) => calculateLineItem(catalog, watchClass, option));
}

/**
 * Extra minutes continue from the planned completion, or from now if that has already
 * passed, so a late approval never promises a time in the past.
 */
export function extendEndsAt(
  endsAt: string,
  extraMinutes: number,
  nowIso: string,
  studioHours: StudioHours,
): string {
  const from = Date.parse(nowIso) > Date.parse(endsAt) ? nowIso : endsAt;
  return computeEndsAt(from, extraMinutes, studioHours);
}

export interface WorkImpact {
  subtotal: number;
  total: number;
  /** What the owner really pays on top, with the order discount applied */
  totalDelta: number;
  endsAt: string;
}

export function previewWorkImpact(
  order: Pick<Booking, 'subtotal' | 'total' | 'discountPct' | 'endsAt'>,
  work: { price: number; minutes: number },
  nowIso: string,
  studioHours: StudioHours,
): WorkImpact {
  const subtotal = order.subtotal + work.price;
  const total = calculateDiscountedTotal(subtotal, order.discountPct);
  return {
    subtotal,
    total,
    totalDelta: total - order.total,
    endsAt: extendEndsAt(order.endsAt, work.minutes, nowIso, studioHours),
  };
}

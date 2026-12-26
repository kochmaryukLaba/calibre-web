import { listRescheduleSlots } from './clientChanges.ts';
import type { Booking, Catalog, OrderView, StudioHours, TimeSlot } from './types.ts';

/** Hour under the left edge of a dragged booking. `from` and `shift` are shares of the studio day. */
export function hourAtDrop(from: number, shift: number, hours: StudioHours): number {
  const length = hours.closeHourUtc - hours.openHourUtc;
  const hour = Math.round(hours.openHourUtc + (from + shift) * length);
  return Math.min(hours.lastStartHourUtc, Math.max(hours.openHourUtc, hour));
}

export function startAtHour(dateKey: string, hour: number): string {
  return `${dateKey}T${String(hour).padStart(2, '0')}:00:00.000Z`;
}

/** Every time on this day an order can be moved to, by watchmaker. */
export function freeSlotsByWatchmaker(
  catalog: Catalog,
  order: OrderView,
  bookings: readonly Booking[],
  dateKey: string,
  nowIso: string,
): Map<string, TimeSlot[]> {
  return new Map(
    catalog.watchmakers.map((w) => [
      w.id,
      listRescheduleSlots(
        catalog,
        order,
        order.totalMinutes,
        bookings,
        dateKey,
        nowIso,
        w.id,
      ),
    ]),
  );
}

import { getAvailableSlots } from './schedule.ts';
import type { Booking, Catalog, StudioHours, TimeSlot } from './types.ts';

/** The client is free to change plans until the watch is due at the studio. */
export function canClientChange(
  booking: Pick<Booking, 'status' | 'startsAt'>,
  nowIso: string,
): boolean {
  return (
    booking.status === 'received' &&
    Date.parse(booking.startsAt) > Date.parse(nowIso)
  );
}

export function isStudioSlot(startsAt: string, hours: StudioHours): boolean {
  const ms = Date.parse(startsAt);
  const hour = new Date(ms).getUTCHours();
  return (
    ms % 3_600_000 === 0 &&
    hour >= hours.openHourUtc &&
    hour <= hours.lastStartHourUtc
  );
}

/** Free times with the same watchmaker; the booking does not block itself. */
export function listRescheduleSlots(
  catalog: Catalog,
  booking: Booking,
  totalMinutes: number,
  bookings: readonly Booking[],
  dateUtc: string,
  nowIso: string,
): TimeSlot[] {
  return getAvailableSlots({
    catalog,
    bookings: bookings.filter((b) => b.id !== booking.id),
    dateUtc,
    durationMinutes: totalMinutes,
    watchmakerId: booking.watchmakerId,
    nowIso,
  }).filter((s) => Date.parse(s.startsAt) !== Date.parse(booking.startsAt));
}

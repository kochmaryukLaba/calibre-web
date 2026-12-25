import type { Booking, Catalog, StudioHours, TimeSlot } from './types.ts';

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;

/**
 * Computes UTC completion timestamp given a start time and work duration in minutes.
 * Work runs during [openHourUtc, closeHourUtc) each day and rolls over to next day's openHourUtc.
 */
export function computeEndsAt(
  startsAtIso: string,
  durationMinutes: number,
  studioHours: StudioHours,
): string {
  const startMs = Date.parse(startsAtIso);
  if (Number.isNaN(startMs)) {
    throw new Error(`Invalid ISO timestamp: ${startsAtIso}`);
  }
  if (durationMinutes <= 0) {
    return new Date(startMs).toISOString();
  }

  const openMinutes = studioHours.openHourUtc * 60;
  const closeMinutes = studioHours.closeHourUtc * 60;
  const startDate = new Date(startMs);

  let dayStartUtc = Date.UTC(
    startDate.getUTCFullYear(),
    startDate.getUTCMonth(),
    startDate.getUTCDate(),
  );
  let minuteOfDay =
    startDate.getUTCHours() * 60 +
    startDate.getUTCMinutes() +
    Math.floor(startDate.getUTCSeconds() / 60);

  if (minuteOfDay < openMinutes) {
    minuteOfDay = openMinutes;
  } else if (minuteOfDay >= closeMinutes) {
    dayStartUtc += MS_PER_DAY;
    minuteOfDay = openMinutes;
  }

  let remaining = Math.trunc(durationMinutes);

  while (remaining > 0) {
    const availableToday = closeMinutes - minuteOfDay;
    if (remaining <= availableToday) {
      minuteOfDay += remaining;
      remaining = 0;
    } else {
      remaining -= availableToday;
      dayStartUtc += MS_PER_DAY;
      minuteOfDay = openMinutes;
    }
  }

  return new Date(dayStartUtc + minuteOfDay * MS_PER_MINUTE).toISOString();
}

/**
 * Half-open interval overlap check: [startA, endA) overlaps [startB, endB).
 */
export function intervalsOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string,
): boolean {
  const a0 = Date.parse(startA);
  const a1 = Date.parse(endA);
  const b0 = Date.parse(startB);
  const b1 = Date.parse(endB);
  return a0 < b1 && b0 < a1;
}

export function isWatchmakerAvailable(
  bookings: readonly Booking[],
  watchmakerId: string,
  startsAt: string,
  endsAt: string,
  excludeBookingId?: string,
): boolean {
  for (const booking of bookings) {
    if (booking.status === 'cancelled') continue;
    if (booking.watchmakerId !== watchmakerId) continue;
    if (excludeBookingId && booking.id === excludeBookingId) continue;
    if (intervalsOverlap(startsAt, endsAt, booking.startsAt, booking.endsAt)) {
      return false;
    }
  }
  return true;
}

export interface GetSlotsParams {
  catalog: Catalog;
  bookings: readonly Booking[];
  /** UTC date string in YYYY-MM-DD format */
  dateUtc: string;
  durationMinutes: number;
  /** Watchmaker ID or 'any' */
  watchmakerId: string;
  /** Reference "now" ISO timestamp; slots must start strictly in the future */
  nowIso: string;
}

export function getAvailableSlots({
  catalog,
  bookings,
  dateUtc,
  durationMinutes,
  watchmakerId,
  nowIso,
}: GetSlotsParams): TimeSlot[] {
  if (durationMinutes <= 0) {
    return [];
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateUtc);
  if (!match) {
    return [];
  }

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const nowMs = Date.parse(nowIso);

  const candidateIds =
    watchmakerId === 'any'
      ? catalog.watchmakers.map((w) => w.id)
      : catalog.watchmakers.some((w) => w.id === watchmakerId)
        ? [watchmakerId]
        : [];

  if (candidateIds.length === 0) {
    return [];
  }

  const { openHourUtc, lastStartHourUtc } = catalog.studioHours;
  const slots: TimeSlot[] = [];

  for (let hour = openHourUtc; hour <= lastStartHourUtc; hour++) {
    const startMs = Date.UTC(year, month, day, hour, 0, 0, 0);
    if (startMs <= nowMs) {
      continue;
    }
    const startsAt = new Date(startMs).toISOString();
    const endsAt = computeEndsAt(startsAt, durationMinutes, catalog.studioHours);

    const availableWatchmakerIds = candidateIds.filter((id) =>
      isWatchmakerAvailable(bookings, id, startsAt, endsAt),
    );

    if (availableWatchmakerIds.length > 0) {
      slots.push({
        watchmakerId: availableWatchmakerIds[0],
        availableWatchmakerIds,
        startsAt,
        endsAt,
      });
    }
  }

  return slots;
}

/**
 * Counts how many studio working minutes of [bookingStart, bookingEnd) fall within [windowStart, windowEnd).
 */
export function calculateWorkingMinutesInWindow(
  bookingStartIso: string,
  bookingEndIso: string,
  windowStartIso: string,
  windowEndIso: string,
  studioHours: StudioHours,
): number {
  const startMs = Math.max(Date.parse(bookingStartIso), Date.parse(windowStartIso));
  const endMs = Math.min(Date.parse(bookingEndIso), Date.parse(windowEndIso));

  if (endMs <= startMs) {
    return 0;
  }

  const openMinutes = studioHours.openHourUtc * 60;
  const closeMinutes = studioHours.closeHourUtc * 60;

  const firstDate = new Date(startMs);
  let dayStartUtc = Date.UTC(
    firstDate.getUTCFullYear(),
    firstDate.getUTCMonth(),
    firstDate.getUTCDate(),
  );

  let totalMinutes = 0;

  while (dayStartUtc < endMs) {
    const workStart = dayStartUtc + openMinutes * MS_PER_MINUTE;
    const workEnd = dayStartUtc + closeMinutes * MS_PER_MINUTE;

    const overlapStart = Math.max(startMs, workStart);
    const overlapEnd = Math.min(endMs, workEnd);

    if (overlapEnd > overlapStart) {
      totalMinutes += Math.floor((overlapEnd - overlapStart) / MS_PER_MINUTE);
    }

    dayStartUtc += MS_PER_DAY;
  }

  return totalMinutes;
}

export function formatUtcDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

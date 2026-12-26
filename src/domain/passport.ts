import type { OrderStatus, TimingReading } from './types.ts';

/** Daily rate the workshop accepts after service, seconds per day. */
export const RATE_TARGET = { min: -4, max: 6 } as const;
export const MAX_BEAT_ERROR_MS = 0.6;
export const WARRANTY_MONTHS = 24;

export function meetsTimingTarget(
  reading: Pick<TimingReading, 'rateSpd' | 'beatErrorMs'>,
): boolean {
  return (
    reading.rateSpd >= RATE_TARGET.min &&
    reading.rateSpd <= RATE_TARGET.max &&
    reading.beatErrorMs <= MAX_BEAT_ERROR_MS
  );
}

/**
 * Last day of the warranty, or null while there is none: it starts when the
 * client gets the watch back, not when the work is planned to end.
 */
export function warrantyUntil(order: {
  status: OrderStatus;
  deliveredAt: string | null;
}): string | null {
  if (order.status !== 'delivered' || !order.deliveredAt) return null;
  const end = new Date(order.deliveredAt);
  const day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + WARRANTY_MONTHS);
  const daysInMonth = new Date(
    Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0),
  ).getUTCDate();
  end.setUTCDate(Math.min(day, daysInMonth));
  return end.toISOString();
}

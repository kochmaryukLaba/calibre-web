import { CATALOG } from '../data/catalog.ts';
import { ORDER_STATUS_LABELS, formatCurrency, formatRateSpd, formatUtcDateTime } from './format.ts';
import type { Booking, DataSnapshot, OrderEvent, TimingReading, WorkRequest } from './types.ts';

type Draft = Omit<OrderEvent, 'id'>;

const created = (b: Booking, at: string): Draft => ({
  bookingId: b.id,
  kind: 'order.created',
  actor: 'client',
  data: { total: b.total, starts_at: b.startsAt },
  createdAt: at,
});

const timing = (t: TimingReading, at: string): Draft => ({
  bookingId: t.bookingId,
  kind: 'timing.recorded',
  actor: 'workshop',
  data: { stage: t.stage, rate_spd: t.rateSpd },
  createdAt: at,
});

const work = (r: WorkRequest, status: WorkRequest['status'], at: string): Draft => ({
  bookingId: r.bookingId,
  kind: status === 'pending' ? 'work.proposed' : `work.${status}`,
  actor: status === 'approved' || status === 'declined' ? 'client' : 'workshop',
  data: { service_name: r.serviceName, price: r.price },
  createdAt: at,
});

const withIds = (drafts: Draft[], from: number): OrderEvent[] =>
  drafts.map((draft, index) => ({ id: `ev-${from + index + 1}`, ...draft }));

const marksOf = (snapshot: DataSnapshot, bookingId: string) =>
  snapshot.intakeMarks
    .filter((m) => m.bookingId === bookingId)
    .map((m) => JSON.stringify([m.x, m.y, m.kind, m.note]))
    .sort();

/**
 * What changed between two states of a session. In cloud mode database triggers
 * do the same (migration 7).
 */
export function diffOrderEvents(
  before: DataSnapshot,
  after: DataSnapshot,
  nowIso: string,
  movedBy: Draft['actor'] = 'client',
): OrderEvent[] {
  const drafts: Draft[] = [];
  const add = (bookingId: string, kind: Draft['kind'], actor: Draft['actor'], data: Draft['data']) =>
    drafts.push({ bookingId, kind, actor, data, createdAt: nowIso });

  const bookings = new Map(before.bookings.map((b) => [b.id, b]));
  for (const next of after.bookings) {
    const prev = bookings.get(next.id);
    if (!prev) {
      drafts.push(created(next, nowIso));
      continue;
    }
    if (prev.startsAt !== next.startsAt) {
      add(next.id, 'order.rescheduled', movedBy, { from: prev.startsAt, to: next.startsAt });
    }
    if (prev.watchmakerId !== next.watchmakerId) {
      add(next.id, 'order.reassigned', 'workshop', {
        from: prev.watchmakerId,
        to: next.watchmakerId,
        watchmaker: CATALOG.watchmakers.find((w) => w.id === next.watchmakerId)?.name ?? '',
      });
    }
    if (prev.total !== next.total || prev.discountPct !== next.discountPct) {
      add(next.id, 'order.updated', 'workshop', {
        from_total: prev.total,
        to_total: next.total,
        discount_pct: next.discountPct,
      });
    }
    if (prev.status !== next.status) {
      add(next.id, 'order.status_changed', next.cancelledByClient ? 'client' : 'workshop', {
        from: prev.status,
        to: next.status,
      });
    }
    const marks = marksOf(after, next.id);
    if (marks.join() !== marksOf(before, next.id).join()) {
      add(next.id, 'intake.recorded', 'workshop', { count: marks.length });
    }
  }

  const readings = new Map(before.timingReadings.map((t) => [t.id, t]));
  for (const next of after.timingReadings) {
    const prev = readings.get(next.id);
    if (
      !prev ||
      prev.rateSpd !== next.rateSpd ||
      prev.amplitudeDeg !== next.amplitudeDeg ||
      prev.beatErrorMs !== next.beatErrorMs ||
      prev.waterAtm !== next.waterAtm
    ) {
      drafts.push(timing(next, nowIso));
    }
  }

  const requests = new Map(before.workRequests.map((r) => [r.id, r]));
  for (const next of after.workRequests) {
    if (requests.get(next.id)?.status !== next.status) {
      drafts.push(work(next, next.status, nowIso));
    }
  }

  return withIds(drafts, before.orderEvents.length);
}

/** History of orders saved before it was recorded: only facts that carry their own date. */
export function reconstructOrderEvents(snapshot: DataSnapshot, nowIso: string): OrderEvent[] {
  const now = Date.parse(nowIso);
  const past = (iso: string) => (Date.parse(iso) > now ? nowIso : iso);
  const drafts: Draft[] = [
    ...snapshot.bookings.map((b) => created(b, past(b.createdAt))),
    ...snapshot.timingReadings.map((t) => timing(t, past(t.measuredAt))),
    ...snapshot.workRequests.map((r) => work(r, 'pending', past(r.createdAt))),
    ...snapshot.workRequests.flatMap((r) => (r.decidedAt ? [work(r, r.status, past(r.decidedAt))] : [])),
    ...snapshot.bookings.flatMap((b): Draft[] =>
      b.deliveredAt
        ? [{
            bookingId: b.id,
            kind: 'order.status_changed',
            actor: 'workshop',
            data: { from: 'ready', to: 'delivered' },
            createdAt: past(b.deliveredAt),
          }]
        : [],
    ),
  ];
  // sort() is stable, so events with the same time keep the order above
  drafts.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  return withIds(drafts, 0);
}

/** One plain sentence per event. */
export function describeOrderEvent({ kind, data }: OrderEvent): string {
  switch (kind) {
    case 'order.created':
      return `Order booked for ${formatUtcDateTime(String(data.starts_at))}, ${formatCurrency(Number(data.total))}`;
    case 'order.status_changed':
      return data.to === 'cancelled'
        ? 'Order cancelled'
        : `Moved from ${ORDER_STATUS_LABELS[data.from]} to ${ORDER_STATUS_LABELS[data.to]}`;
    case 'order.rescheduled':
      return `Visit moved to ${formatUtcDateTime(String(data.to))}`;
    case 'order.reassigned':
      return `Given to ${data.watchmaker}`;
    case 'order.updated':
      return `Total changed from ${formatCurrency(Number(data.from_total))} to ${formatCurrency(Number(data.to_total))}${
        Number(data.discount_pct) > 0 ? ` with ${data.discount_pct}% off` : ''
      }`;
    case 'work.proposed':
      return `Extra work proposed: ${data.service_name}, ${formatCurrency(Number(data.price))}`;
    case 'work.approved':
      return `Extra work approved: ${data.service_name}`;
    case 'work.declined':
      return `Extra work declined: ${data.service_name}`;
    case 'work.withdrawn':
      return `Extra work withdrawn: ${data.service_name}`;
    case 'intake.recorded':
      return Number(data.count) === 0
        ? 'Intake marks cleared'
        : `Intake marks saved: ${data.count}`;
    case 'timing.recorded':
      return `Rate ${data.stage} service: ${formatRateSpd(Number(data.rate_spd))}`;
  }
}

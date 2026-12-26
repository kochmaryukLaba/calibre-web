import { formatUtcDateKey } from './schedule.ts';
import type { OrderView } from './types.ts';

export type AttentionKind =
  | 'overdue'
  | 'waiting_client'
  | 'drop_off_today'
  | 'to_collect';

/** Most urgent first. */
export const ATTENTION_KINDS: ReadonlyArray<{ id: AttentionKind; label: string }> = [
  { id: 'overdue', label: 'Overdue' },
  { id: 'waiting_client', label: 'Waiting for the client' },
  { id: 'drop_off_today', label: 'Drop-off today' },
  { id: 'to_collect', label: 'Ready to collect' },
];

/** Work was promised by now and is not finished. */
export function isOverdue(order: OrderView, nowMs: number): boolean {
  return (
    order.status !== 'ready' &&
    order.status !== 'delivered' &&
    order.status !== 'cancelled' &&
    Date.parse(order.endsAt) < nowMs
  );
}

/** Why an order needs someone today. One order can have several reasons. */
export function attentionKinds(order: OrderView, nowMs: number): AttentionKind[] {
  if (order.status === 'delivered' || order.status === 'cancelled') return [];
  const kinds: AttentionKind[] = [];
  if (isOverdue(order, nowMs)) kinds.push('overdue');
  if (order.workRequests.some((r) => r.status === 'pending')) {
    kinds.push('waiting_client');
  }
  if (
    order.status === 'received' &&
    formatUtcDateKey(new Date(order.startsAt)) === formatUtcDateKey(new Date(nowMs))
  ) {
    kinds.push('drop_off_today');
  }
  if (order.status === 'ready') kinds.push('to_collect');
  return kinds;
}

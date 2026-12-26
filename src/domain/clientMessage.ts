import { isOverdue } from './attention.ts';
import { formatCurrency, formatUtcDateTime } from './format.ts';
import type { OrderView } from './types.ts';

function statusLine(order: OrderView, nowMs: number): string {
  const pending = order.workRequests.find((r) => r.status === 'pending');
  if (pending && order.status !== 'cancelled' && order.status !== 'delivered') {
    return `we found something that needs your decision: ${pending.serviceName}, ${formatCurrency(pending.price)}. Please approve or decline it on the order page.`;
  }
  if (isOverdue(order, nowMs) && order.status !== 'received') {
    return 'the work is taking longer than planned. We will confirm the new time shortly.';
  }
  switch (order.status) {
    case 'received':
      return Date.parse(order.startsAt) > nowMs
        ? `your booking is confirmed for ${formatUtcDateTime(order.startsAt)}.`
        : 'your order is open and waiting for its turn on the bench.';
    case 'diagnostics':
      return 'we are checking how it runs and will tell you if anything else needs attention.';
    case 'in_service':
      return `the work is under way. We expect to finish by ${formatUtcDateTime(order.endsAt)}.`;
    case 'timing_test':
      return 'the work is done and it is in its final timing test.';
    case 'ready':
      return order.handoffMode === 'studio'
        ? 'it is ready. You can collect it during studio hours.'
        : 'it is ready and will be sent to you by insured courier.';
    case 'delivered':
      return 'thank you for trusting us with it. The service record is on the order page.';
    case 'cancelled':
      return 'this order was cancelled. You are welcome to book again at any time.';
  }
}

/** Text the workshop pastes into its own messenger. Nothing is sent from here. */
export function buildClientMessage(
  order: OrderView,
  trackUrl: string,
  nowMs: number,
): string {
  const firstName = order.client.name.trim().split(/\s+/)[0] || 'there';
  return [
    `Hello ${firstName}, about your ${order.watch.brand} ${order.watch.model} (${order.number}): ${statusLine(order, nowMs)}`,
    trackUrl,
    'Calibre Studio',
  ].join('\n');
}

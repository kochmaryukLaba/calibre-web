import { ORDER_STATUS_LABELS } from '../../domain/format.ts';
import type { OrderStatus } from '../../domain/types.ts';

const STATUS_STYLE: Record<OrderStatus, string> = {
  received: 'text-status-received border-status-received/35 bg-status-received/10',
  diagnostics:
    'text-status-diagnostics border-status-diagnostics/35 bg-status-diagnostics/10',
  in_service:
    'text-status-in-service border-status-in-service/35 bg-status-in-service/10',
  timing_test:
    'text-status-timing-test border-status-timing-test/35 bg-status-timing-test/10',
  ready: 'text-status-ready border-status-ready/35 bg-status-ready/10',
  delivered:
    'text-status-delivered border-status-delivered/35 bg-status-delivered/10',
  cancelled:
    'text-status-cancelled border-status-cancelled/35 bg-status-cancelled/10',
};

const DOT_STYLE: Record<OrderStatus, string> = {
  received: 'bg-status-received',
  diagnostics: 'bg-status-diagnostics',
  in_service: 'bg-status-in-service',
  timing_test: 'bg-status-timing-test',
  ready: 'bg-status-ready',
  delivered: 'bg-status-delivered',
  cancelled: 'bg-status-cancelled',
};

export function StatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[6px] border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${STATUS_STYLE[status]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${DOT_STYLE[status]}`} aria-hidden="true" />
      {ORDER_STATUS_LABELS[status] ?? status}
    </span>
  );
}

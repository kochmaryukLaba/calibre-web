import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import { BOARD_STATUSES, type OrderStatus } from '../domain/types.ts';
import {
  formatCurrency,
  formatDuration,
  formatRateSpd,
  formatUtcDateTime,
} from '../domain/format.ts';
import { Panel } from '../components/ui/Panel.tsx';
import { StatusBadge } from '../components/ui/StatusBadge.tsx';
import { Button } from '../components/ui/Button.tsx';

function getNextBoardStatus(current: OrderStatus): OrderStatus | null {
  const idx = BOARD_STATUSES.indexOf(current);
  if (idx === -1 || idx >= BOARD_STATUSES.length - 1) return null;
  return BOARD_STATUSES[idx + 1];
}

export function WorkshopOrdersPage() {
  const { source, orders, loading, error } = useData();
  const [showCancelled, setShowCancelled] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (loading) {
    return <div className="py-12 text-sm text-muted">Loading workshop orders…</div>;
  }

  if (error) {
    return (
      <Panel className="p-6 border-status-cancelled/40">
        <p className="text-sm text-status-cancelled">{error}</p>
      </Panel>
    );
  }

  const visibleOrders = showCancelled
    ? orders
    : orders.filter((o) => o.status !== 'cancelled');

  const handleAdvance = async (bookingId: string, nextStatus: OrderStatus) => {
    setBusyId(bookingId);
    try {
      await source.setStatus(bookingId, nextStatus);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span className="font-mono text-xs uppercase tracking-wider text-brass">
            Stage 4 Placeholder · Live LocalSource Feed
          </span>
          <h1 className="mt-1 font-display text-3xl font-semibold text-text">
            Workshop Orders ({visibleOrders.length})
          </h1>
          <p className="mt-1 text-xs text-muted">
            Full Kanban board &amp; order drawer arrive in Stage 4. Advancing any
            order here syncs immediately to other open tabs via BroadcastChannel.
          </p>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-muted cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showCancelled}
            onChange={(e) => setShowCancelled(e.target.checked)}
            className="h-3.5 w-3.5 accent-brass rounded"
          />
          Show cancelled orders
        </label>
      </div>

      {visibleOrders.length === 0 ? (
        <Panel className="p-8 text-center text-sm text-muted">
          No orders match the current filter.
        </Panel>
      ) : (
        <div className="grid gap-3">
          {visibleOrders.map((order) => {
            const nextStatus = getNextBoardStatus(order.status);
            const afterReading = order.timingReadings.find(
              (r) => r.stage === 'after',
            );
            const beforeReading = order.timingReadings.find(
              (r) => r.stage === 'before',
            );
            const latestReading = afterReading ?? beforeReading;

            return (
              <Panel
                key={order.id}
                elevated
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-medium text-brass tabular-nums">
                      {order.number}
                    </span>
                    <StatusBadge status={order.status} />
                    <span className="text-sm font-medium text-text truncate">
                      {order.watch.brand} {order.watch.model}
                    </span>
                    {order.intakeMarks.length > 0 && (
                      <span className="font-mono text-[11px] text-muted">
                        · {order.intakeMarks.length} defect mark(s)
                      </span>
                    )}
                    {latestReading && (
                      <span className="font-mono text-[11px] text-status-timing-test tabular-nums">
                        · {formatRateSpd(latestReading.rateSpd)}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                    <span>{order.client.name}</span>
                    <span>{order.watchmaker.name}</span>
                    <span className="font-mono tabular-nums">
                      {formatUtcDateTime(order.startsAt)} ·{' '}
                      {formatDuration(order.totalMinutes)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 sm:justify-end shrink-0">
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-sm font-semibold text-text">
                      {formatCurrency(order.total)}
                    </div>
                    <div className="text-[11px] text-muted">
                      {order.items.length} item(s)
                    </div>
                  </div>

                  {nextStatus && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busyId === order.id}
                      onClick={() => handleAdvance(order.id, nextStatus)}
                    >
                      Advance
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </Panel>
            );
          })}
        </div>
      )}
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { Download, Plus, Search } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import { useWorkshop } from '../data/useWorkshop.ts';
import {
  ATTENTION_KINDS,
  attentionKinds,
  isOverdue,
  type AttentionKind,
} from '../domain/attention.ts';
import { buildOrdersCsv, triggerCsvDownload } from '../domain/csvExport.ts';
import { canTransitionStatus } from '../domain/kpi.ts';
import {
  BOARD_STATUSES,
  type OrderStatus,
  type OrderView,
  type WatchClassId,
} from '../domain/types.ts';
import {
  ORDER_STATUS_LABELS,
  formatCurrency,
  formatDuration,
  formatRateSpd,
  formatUtcDateTime,
} from '../domain/format.ts';
import { Panel } from '../components/ui/Panel.tsx';
import { Toast } from '../components/ui/Toast.tsx';
import { Button, LinkButton } from '../components/ui/Button.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { OrderDrawer } from '../components/workshop/OrderDrawer.tsx';

const COLUMN_ACCENT: Record<OrderStatus, string> = {
  received: 'bg-status-received',
  diagnostics: 'bg-status-diagnostics',
  in_service: 'bg-status-in-service',
  timing_test: 'bg-status-timing-test',
  ready: 'bg-status-ready',
  delivered: 'bg-status-delivered',
  cancelled: 'bg-status-cancelled',
};

function OrderCardContent({
  order,
  onOpen,
  onStatusChange,
  now,
  canCancel = false,
  isOverlay = false,
}: {
  order: OrderView;
  onOpen: () => void;
  onStatusChange?: (status: OrderStatus) => void;
  now: number;
  canCancel?: boolean;
  isOverlay?: boolean;
}) {
  const latestTiming =
    order.timingReadings.find((r) => r.stage === 'after') ??
    order.timingReadings.find((r) => r.stage === 'before');

  return (
    <div
      className={`rounded-[8px] border bg-raised p-3 transition-colors ${
        isOverlay
          ? 'border-brass shadow-2xl'
          : 'border-line hover:border-brass/50'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={onOpen}
          className="min-w-0 flex-1 text-left cursor-pointer"
        >
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className="whitespace-nowrap font-mono text-xs font-semibold text-brass tabular-nums">
              {order.number}
            </span>
            {order.intakeMarks.length > 0 && (
              <span className="whitespace-nowrap rounded bg-status-cancelled/15 px-1.5 py-0.5 font-mono text-[11px] text-status-cancelled">
                {order.intakeMarks.length}{' '}
                {order.intakeMarks.length === 1 ? 'mark' : 'marks'}
              </span>
            )}
          </div>
          {isOverdue(order, now) && (
            <div className="mt-1 text-[11px] text-status-cancelled">
              Overdue since {formatUtcDateTime(order.endsAt).replace(' UTC', '')}
            </div>
          )}
          {order.workRequests.some((r) => r.status === 'pending') && (
            <div className="mt-1 text-[11px] text-brass">Awaiting client</div>
          )}
          {order.status === 'received' && order.rescheduledFrom && (
            <div className="mt-1 text-[11px] text-brass">Moved by client</div>
          )}
          {order.cancelledByClient && (
            <div className="mt-1 text-[11px] text-status-cancelled">
              Cancelled by client
            </div>
          )}
          <div className="mt-1 text-sm font-medium text-text leading-snug">
            {order.watch.brand} {order.watch.model}
          </div>
          <div className="mt-0.5 text-xs leading-snug text-muted">
            {order.client.name} · {order.watchmaker.name.split(' ')[0]}
          </div>
        </button>

      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-line/70 pt-2 font-mono text-[11px] tabular-nums">
        <span className="font-medium text-text">
          {formatCurrency(order.total)}
        </span>
        {latestTiming ? (
          <span
            className={
              latestTiming.stage === 'after'
                ? 'text-status-ready'
                : 'text-status-timing-test'
            }
          >
            {formatRateSpd(latestTiming.rateSpd)}
          </span>
        ) : (
          <span className="text-muted">
            {formatUtcDateTime(order.startsAt).replace(' UTC', '')}
          </span>
        )}
      </div>

      {/* Accessible status switcher for keyboard & mobile */}
      {onStatusChange && order.status !== 'cancelled' && (
        <div className="mt-2 pt-1.5 border-t border-line/50">
          <select
            aria-label={`Change status for ${order.number}`}
            value={order.status}
            // The card around it is draggable
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onChange={(e) => onStatusChange(e.target.value as OrderStatus)}
            className="w-full rounded-[5px] border border-line bg-bg px-2 py-2.5 lg:py-1 text-[11px] text-muted hover:border-brass/50 hover:text-text cursor-pointer"
          >
            {(canCancel ? [...BOARD_STATUSES, 'cancelled' as const] : BOARD_STATUSES).map((st) => (
              <option
                key={st}
                value={st}
                disabled={!canTransitionStatus(order.status, st)}
              >
                {st === order.status ? '' : 'Move to '}
                {ORDER_STATUS_LABELS[st]}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

function DraggableOrderCard({
  order,
  onOpen,
  onStatusChange,
  now,
  canCancel,
}: {
  order: OrderView;
  onOpen: () => void;
  onStatusChange: (status: OrderStatus) => void;
  now: number;
  canCancel: boolean;
}) {
  const { listeners, setNodeRef, transform, isDragging } =
    useDraggable({
      id: order.id,
      disabled: order.status === 'cancelled',
    });

  const style = transform
    ? { transform: CSS.Translate.toString(transform) }
    : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      className={`select-none ${isDragging ? 'opacity-35' : ''} ${
        order.status === 'cancelled' ? '' : 'cursor-grab active:cursor-grabbing'
      }`}
    >
      <OrderCardContent
        order={order}
        onOpen={onOpen}
        onStatusChange={onStatusChange}
        now={now}
        canCancel={canCancel}
      />
    </div>
  );
}

const CARDS_SHOWN = 8;

/** A long stage starts with a few cards and opens on request. */
function useCardLimit(orders: OrderView[]) {
  const [all, setAll] = useState(false);
  const hidden = all ? 0 : Math.max(0, orders.length - CARDS_SHOWN);
  return {
    shown: hidden > 0 ? orders.slice(0, CARDS_SHOWN) : orders,
    more: hidden > 0 && (
      <button
        type="button"
        onClick={() => setAll(true)}
        className="cursor-pointer py-2.5 text-xs text-muted hover:text-brass"
      >
        Show {hidden} more
      </button>
    ),
  };
}

function MobileCards({
  orders,
  onOpenOrder,
  onStatusChange,
  now,
  canCancel,
}: {
  orders: OrderView[];
  onOpenOrder: (id: string) => void;
  onStatusChange: (orderId: string, status: OrderStatus) => void;
  now: number;
  canCancel: boolean;
}) {
  const { shown, more } = useCardLimit(orders);
  return (
    <>
      {shown.map((order) => (
        <OrderCardContent
          now={now}
          key={order.id}
          order={order}
          onOpen={() => onOpenOrder(order.id)}
          onStatusChange={(next) => onStatusChange(order.id, next)}
          canCancel={canCancel}
        />
      ))}
      {more}
    </>
  );
}

function KanbanColumn({
  status,
  orders,
  onOpenOrder,
  onStatusChange,
  now,
  canCancel,
}: {
  status: OrderStatus;
  orders: OrderView[];
  onOpenOrder: (id: string) => void;
  onStatusChange: (orderId: string, status: OrderStatus) => void;
  now: number;
  canCancel: boolean;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: status });
  const { shown, more } = useCardLimit(orders);

  return (
    <div
      ref={setNodeRef}
      className={`flex min-h-[420px] flex-col rounded-[10px] border p-2.5 transition-colors ${
        isOver
          ? 'border-brass bg-brass-soft/50'
          : 'border-line bg-surface/80'
      }`}
    >
      <div className="mb-2.5 flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <span
            className={`h-2 w-2 rounded-full ${COLUMN_ACCENT[status]}`}
            aria-hidden="true"
          />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text">
            {ORDER_STATUS_LABELS[status]}
          </h2>
        </div>
        <span className="font-mono text-xs text-muted tabular-nums">
          {orders.length}
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-2">
        {orders.length === 0 ? (
          <div className="flex flex-1 items-center justify-center rounded-[6px] border border-dashed border-line/70 p-4 text-center text-[11px] text-muted">
            No orders
          </div>
        ) : (
          shown.map((order) => (
            <DraggableOrderCard
              now={now}
              key={order.id}
              order={order}
              onOpen={() => onOpenOrder(order.id)}
              onStatusChange={(next) => onStatusChange(order.id, next)}
              canCancel={canCancel}
            />
          ))
        )}
        {more}
      </div>
    </div>
  );
}

export function WorkshopOrdersPage() {
  const { source, catalog, orders: allOrders, loading, error } = useData();
  const { staff, orders } = useWorkshop();
  const isWatchmaker = staff?.role === 'watchmaker';
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [watchmakerFilter, setWatchmakerFilter] = useState<string>('all');
  const [classFilter, setClassFilter] = useState<
    'all' | 'cancelled' | WatchClassId
  >('all');
  const showCancelled = classFilter === 'cancelled';
  const [attention, setAttention] = useState<AttentionKind | null>(null);
  const [moved, setMoved] = useState<{
    id: string;
    number: string;
    from: OrderStatus;
    to: OrderStatus;
  } | null>(null);
  const [cancelling, setCancelling] = useState<OrderView | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [mobileStatus, setMobileStatus] = useState<OrderStatus>('received');
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Press and hold, so a swipe still scrolls the board
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!moved) return;
    const timer = window.setTimeout(() => setMoved(null), 8000);
    return () => window.clearTimeout(timer);
  }, [moved]);

  const selectedOrderId = searchParams.get('order');
  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? null,
    [orders, selectedOrderId],
  );

  // A link can lead to an order of a colleague
  const otherBench =
    selectedOrder || !selectedOrderId
      ? undefined
      : allOrders.find((o) => o.id === selectedOrderId);

  const openOrder = (id: string) => {
    setSearchParams({ order: id });
  };

  const closeOrder = () => {
    setSearchParams({});
  };

  const watchmakerStats = useMemo(() => {
    return catalog.watchmakers.map((wm) => {
      const active = orders.filter(
        (o) =>
          o.watchmakerId === wm.id &&
          o.status !== 'delivered' &&
          o.status !== 'cancelled',
      );
      const minutes = active.reduce((s, o) => s + o.totalMinutes, 0);
      const value = active.reduce((s, o) => s + o.total, 0);
      return { wm, count: active.length, minutes, value };
    });
  }, [catalog.watchmakers, orders]);

  const filteredOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    const boardSince = new Date().getTime() - 30 * 86_400_000;
    return orders.filter((o) => {
      if (showCancelled !== (o.status === 'cancelled')) return false;
      if (attention && !attentionKinds(o, now).includes(attention)) return false;
      // Older deliveries leave the board unless searched for; they stay in Clients and in the watch history
      if (!q && o.deliveredAt && Date.parse(o.deliveredAt) < boardSince) {
        return false;
      }
      if (watchmakerFilter !== 'all' && o.watchmakerId !== watchmakerFilter) {
        return false;
      }
      if (
        classFilter !== 'all' &&
        classFilter !== 'cancelled' &&
        o.watch.watchClass !== classFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        o.number.toLowerCase().includes(q) ||
        o.client.name.toLowerCase().includes(q) ||
        o.watch.brand.toLowerCase().includes(q) ||
        o.watch.model.toLowerCase().includes(q) ||
        o.watch.reference.toLowerCase().includes(q) ||
        o.watch.serial.toLowerCase().includes(q)
      );
    }).sort((a, b) =>
      // Latest deliveries first; everything else keeps the newest booking on top
      a.deliveredAt && b.deliveredAt
        ? Date.parse(b.deliveredAt) - Date.parse(a.deliveredAt)
        : 0,
    );
  }, [orders, showCancelled, attention, now, watchmakerFilter, classFilter, query]);

  const attentionCounts = useMemo(() => {
    const kinds = orders.flatMap((o) => attentionKinds(o, now));
    return ATTENTION_KINDS.map((k) => ({
      ...k,
      count: kinds.filter((id) => id === k.id).length,
    })).filter((k) => k.count > 0 || k.id === attention);
  }, [orders, now, attention]);

  const handleExportCsv = () => {
    const csv = buildOrdersCsv(filteredOrders);
    triggerCsvDownload('calibre-studio-orders.csv', csv);
  };

  const columnsToShow: readonly OrderStatus[] = showCancelled
    ? ['cancelled']
    : BOARD_STATUSES;

  const moveOrder = async (
    orderId: string,
    nextStatus: OrderStatus,
    canUndo = true,
  ) => {
    setActionError(null);
    setMoved(null);
    const order = orders.find((o) => o.id === orderId);
    try {
      await source.setStatus(orderId, nextStatus);
      if (order && canUndo && canTransitionStatus(nextStatus, order.status)) {
        setMoved({
          id: orderId,
          number: order.number,
          from: order.status,
          to: nextStatus,
        });
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to update order status.',
      );
    }
  };

  /** Cancelling cannot be taken back, so it asks first. */
  const handleStatusChange = (orderId: string, nextStatus: OrderStatus) => {
    if (nextStatus === 'cancelled') {
      setCancelling(orders.find((o) => o.id === orderId) ?? null);
    } else {
      void moveOrder(orderId, nextStatus);
    }
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over) return;
    const orderId = String(active.id);
    const targetStatus = String(over.id) as OrderStatus;
    const existing = orders.find((o) => o.id === orderId);
    if (!existing || existing.status === targetStatus) return;
    if (!canTransitionStatus(existing.status, targetStatus)) return;
    handleStatusChange(orderId, targetStatus);
  };

  if (loading) {
    return (
      <div className="py-12 text-sm text-muted">Loading workshop board…</div>
    );
  }

  if (error) {
    return (
      <Panel className="p-6 border-status-cancelled/40">
        <p className="text-sm text-status-cancelled">{error}</p>
      </Panel>
    );
  }

  const draggedOrder = activeDragId
    ? orders.find((o) => o.id === activeDragId) ?? null
    : null;

  const filtering =
    query.trim() !== '' ||
    attention !== null ||
    classFilter !== 'all' ||
    watchmakerFilter !== 'all';
  const nothingFound = filtering && filteredOrders.length === 0;
  // While filtering, a phone shows the first stage that has a match
  const shownStatus =
    filtering && !filteredOrders.some((o) => o.status === mobileStatus)
      ? (columnsToShow.find((st) => filteredOrders.some((o) => o.status === st)) ??
        mobileStatus)
      : mobileStatus;
  const mobileOrders = filteredOrders.filter((o) => o.status === shownStatus);

  const clearFilters = () => {
    setQuery('');
    setClassFilter('all');
    setWatchmakerFilter('all');
    setAttention(null);
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-3xl font-semibold text-text">
            {isWatchmaker ? 'Your bench' : 'Workshop Board'}
          </h1>
          {attentionCounts.length > 0 ? (
            <div
              role="group"
              aria-label="Needs attention"
              className="mt-0.5 flex flex-wrap gap-x-4 text-xs"
            >
              {attentionCounts.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  aria-pressed={attention === k.id}
                  onClick={() => setAttention(attention === k.id ? null : k.id)}
                  className={`cursor-pointer py-2.5 underline-offset-4 hover:underline lg:py-1 ${
                    k.id === 'overdue' ? 'text-status-cancelled' : 'text-brass'
                  } ${attention === k.id ? 'underline' : ''}`}
                >
                  {k.count} {k.label.toLowerCase()}
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-0.5 text-xs text-muted">Nothing needs attention.</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 lg:shrink-0 lg:flex-nowrap">
          <div className="relative w-full sm:w-auto">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter order, client, watch…"
              aria-label="Filter workshop orders"
              className="w-full sm:w-52 rounded-[6px] border border-line bg-raised pl-8 pr-3 py-3 lg:py-1.5 text-xs text-text placeholder:text-muted"
            />
          </div>

          <select
            value={classFilter}
            onChange={(e) =>
              setClassFilter(
                e.target.value as 'all' | 'cancelled' | WatchClassId,
              )
            }
            aria-label="Show orders"
            className="rounded-[6px] border border-line bg-raised px-2.5 py-3 lg:py-1.5 text-xs text-text cursor-pointer"
          >
            <option value="all">All orders</option>
            {catalog.watchClasses.map((wc) => (
              <option key={wc.id} value={wc.id}>
                {wc.name}
              </option>
            ))}
            <option value="cancelled">Cancelled</option>
          </select>

          {!isWatchmaker && (
            <Button variant="secondary" size="sm" onClick={handleExportCsv}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </Button>
          )}

          {!isWatchmaker && (
            <LinkButton to="/book" variant="primary" size="sm" className="order-first w-full lg:order-none lg:w-auto">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New Order
            </LinkButton>
          )}
        </div>
      </div>

      {/* Watchmaker Bench Load Strip (click any horologist to filter Kanban) */}
      {!isWatchmaker && (
        <div
          role="group"
          aria-label="Filter board by assigned watchmaker"
          className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4"
        >
          {watchmakerStats.map(({ wm, count, minutes, value }) => {
            const active = watchmakerFilter === wm.id;
            return (
              <button
                key={wm.id}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  setWatchmakerFilter((prev) => (prev === wm.id ? 'all' : wm.id))
                }
                className={`flex items-center justify-between rounded-[8px] border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-brass bg-brass-soft/45'
                    : 'border-line bg-surface/80 hover:border-brass/40'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-text truncate">
                    {wm.name}
                  </div>
                  <div className="text-[11px] text-muted truncate">{wm.title}</div>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0 ml-2">
                  <div className="text-xs font-semibold text-brass">
                    {count} active
                  </div>
                  <div className="text-[11px] text-muted">
                    {formatDuration(minutes)}
                    {staff?.role === 'owner' && ` · ${formatCurrency(value)}`}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {otherBench && (
        <p role="status" className="text-sm text-muted">
          {otherBench.number} is on the bench of {otherBench.watchmaker.name}.
        </p>
      )}

      {actionError && (
        <div className="rounded-[6px] border border-status-cancelled/50 bg-status-cancelled/10 px-3.5 py-2 text-xs text-status-cancelled">
          {actionError}
        </div>
      )}

      {nothingFound && (
        <Panel className="space-y-3 p-8 text-center text-sm text-muted">
          <p role="status">No orders match these filters.</p>
          <Button size="sm" onClick={clearFilters}>
            Clear filters
          </Button>
        </Panel>
      )}

      {/* Mobile (< lg): Column Tab Switcher */}
      <div className={nothingFound ? 'hidden' : 'space-y-3 lg:hidden'}>
        <div
          role="tablist"
          aria-label="Order status columns"
          className="flex gap-1.5 overflow-x-auto pb-1"
        >
          {columnsToShow.map((status) => {
            const count = filteredOrders.filter(
              (o) => o.status === status,
            ).length;
            const active = shownStatus === status;
            return (
              <button
                key={status}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={filtering && count === 0}
                onClick={() => setMobileStatus(status)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-[6px] border px-3 py-3 text-xs font-medium transition-colors cursor-pointer disabled:cursor-default disabled:opacity-40 ${
                  active
                    ? 'border-brass bg-brass text-bg'
                    : 'border-line bg-surface text-muted'
                }`}
              >
                <span>{ORDER_STATUS_LABELS[status]}</span>
                <span className="font-mono text-[11px] opacity-80 tabular-nums">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="space-y-2.5">
          {mobileOrders.length === 0 ? (
            <Panel className="p-8 text-center text-xs text-muted">
              No orders in {ORDER_STATUS_LABELS[shownStatus]}.
            </Panel>
          ) : (
            <MobileCards
              key={shownStatus}
              orders={mobileOrders}
              onOpenOrder={openOrder}
              onStatusChange={handleStatusChange}
              now={now}
              canCancel={!isWatchmaker}
            />
          )}
        </div>
      </div>

      {/* Desktop (>= lg): Drag-and-Drop Kanban Board */}
      <div className={nothingFound ? 'hidden' : 'hidden lg:block'}>
        <DndContext
          sensors={sensors}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        >
          <div
            className={`grid auto-cols-[minmax(168px,1fr)] grid-flow-col gap-3 overflow-x-auto pb-1 ${
              showCancelled ? 'max-w-xs' : ''
            }`}
          >
            {columnsToShow.map((status) => (
              <KanbanColumn
                key={status}
                status={status}
                orders={filteredOrders.filter((o) => o.status === status)}
                onOpenOrder={openOrder}
                onStatusChange={handleStatusChange}
                now={now}
                canCancel={!isWatchmaker}
              />
            ))}
          </div>

          {/* The default ending flies the copy back to the old column after a move */}
          <DragOverlay dropAnimation={null}>
            {draggedOrder && (
              <div className="w-56">
                <OrderCardContent
                  now={now}
                  order={draggedOrder}
                  onOpen={() => {}}
                  isOverlay
                />
              </div>
            )}
          </DragOverlay>
        </DndContext>
      </div>

      {moved && (
        <Toast
          action="Undo"
          onAction={() => void moveOrder(moved.id, moved.from, false)}
        >
          {moved.number} moved to {ORDER_STATUS_LABELS[moved.to]}
        </Toast>
      )}

      <ConfirmDialog
        open={cancelling !== null}
        title={`Cancel order ${cancelling?.number ?? ''}?`}
        description="The booked time becomes free. A cancelled order cannot be opened again."
        confirmLabel="Cancel order"
        cancelLabel="Keep it"
        onConfirm={() => {
          if (cancelling) void moveOrder(cancelling.id, 'cancelled', false);
          setCancelling(null);
        }}
        onCancel={() => setCancelling(null)}
      />

      <OrderDrawer order={selectedOrder} onClose={closeOrder} />
    </div>
  );
}

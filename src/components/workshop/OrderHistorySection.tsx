import { useState } from 'react';
import { describeOrderEvent } from '../../domain/orderEvents.ts';
import { formatUtcDate, formatUtcTime } from '../../domain/format.ts';
import type { OrderEvent, OrderView } from '../../domain/types.ts';

const VISIBLE = 5;

const ACTOR_LABELS: Record<OrderEvent['actor'], string> = {
  client: 'Client',
  workshop: 'Workshop',
  api: 'API',
};

export function OrderHistorySection({ order }: { order: OrderView }) {
  const [showAll, setShowAll] = useState(false);
  const events = showAll ? order.events : order.events.slice(0, VISIBLE);

  return (
    <section aria-labelledby="order-history-title" className="space-y-2">
      <h3
        id="order-history-title"
        className="text-xs font-medium uppercase tracking-wider text-muted"
      >
        Order history
      </h3>
      <ol className="divide-y divide-white/[0.06] rounded-[10px] border border-white/[0.06] bg-bg/60 text-xs">
        {events.map((event) => (
          <li key={event.id} className="flex items-start justify-between gap-4 px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="text-text">{describeOrderEvent(event)}</div>
              <div className="mt-0.5 text-muted">{ACTOR_LABELS[event.actor]}</div>
            </div>
            <time
              dateTime={event.createdAt}
              className="shrink-0 text-right font-mono text-muted tabular-nums"
            >
              {formatUtcDate(event.createdAt)}
              <br />
              {formatUtcTime(event.createdAt)}
            </time>
          </li>
        ))}
      </ol>
      {order.events.length > VISIBLE && (
        <button
          type="button"
          aria-expanded={showAll}
          onClick={() => setShowAll(!showAll)}
          className="text-xs text-brass underline-offset-4 hover:underline"
        >
          {showAll ? 'Show recent only' : `Show all ${order.events.length} events`}
        </button>
      )}
    </section>
  );
}

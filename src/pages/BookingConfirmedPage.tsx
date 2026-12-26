import { useParams } from 'react-router';
import { ArrowRight, CheckCircle2, FileText, Radar } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import {
  formatCurrency,
  formatDuration,
  formatUtcDateTime,
} from '../domain/format.ts';
import { AddToCalendar } from '../components/track/AddToCalendar.tsx';
import { Panel } from '../components/ui/Panel.tsx';
import { LinkButton } from '../components/ui/Button.tsx';
import { StatusBadge } from '../components/ui/StatusBadge.tsx';

export function BookingConfirmedPage() {
  const { id } = useParams();
  const { orders, loading } = useData();

  if (loading) {
    return <div className="py-12 text-sm text-muted">Loading confirmation…</div>;
  }

  const order = orders.find((o) => o.id === id);

  if (!order) {
    return (
      <Panel className="max-w-lg p-6 space-y-4">
        <h1 className="font-display text-2xl font-semibold text-text">
          Booking Not Found
        </h1>
        <p className="text-sm text-muted">
          This order may have been cleared after a demo reset.
        </p>
        <LinkButton to="/book" variant="secondary" size="sm">
            Back to Booking
          </LinkButton>
      </Panel>
    );
  }

  return (
    <Panel className="mx-auto max-w-2xl p-6 space-y-6">
      <div className="flex items-start justify-between gap-4 border-b border-line pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-status-ready">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Booking Confirmed
          </div>
          <h1 className="mt-2 font-display text-3xl font-semibold text-text">
            Order{' '}
            <span className="font-mono text-brass tabular-nums">
              {order.number}
            </span>
          </h1>
          <p className="mt-1 text-sm text-muted">
            {order.watch.brand} {order.watch.model}{' '}
            {order.watch.reference && `· Ref. ${order.watch.reference}`}
          </p>
        </div>
        <StatusBadge status={order.status} />
      </div>

      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted">Client</dt>
          <dd className="mt-0.5 text-text">{order.client.name}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Watchmaker</dt>
          <dd className="mt-0.5 text-text">{order.watchmaker.name}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Drop-off</dt>
          <dd className="mt-0.5 font-mono text-xs text-text tabular-nums">
            {formatUtcDateTime(order.startsAt)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Ready by</dt>
          <dd className="mt-0.5 font-mono text-xs text-brass tabular-nums">
            {formatUtcDateTime(order.endsAt)} ({formatDuration(order.totalMinutes)})
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Handoff</dt>
          <dd className="mt-0.5 text-text">
            {order.handoffMode === 'studio'
              ? 'In-studio drop-off'
              : 'Insured courier'}
          </dd>
        </div>
        {order.notes && (
          <div>
            <dt className="text-xs text-muted">Notes</dt>
            <dd className="mt-0.5 text-xs text-text">{order.notes}</dd>
          </div>
        )}
      </dl>

      <div className="border-t border-line pt-4">
        <div className="text-xs font-medium uppercase tracking-wider text-muted">
          Selected Services
        </div>
        <ul className="mt-2 divide-y divide-line text-sm">
          {order.items.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between py-2"
            >
              <span className="text-text">{item.serviceName}</span>
              <span className="font-mono text-xs text-muted tabular-nums">
                {formatCurrency(item.price)} · {formatDuration(item.minutes)}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
          <span className="text-sm font-medium text-text">Total</span>
          <span className="font-mono text-lg font-semibold text-brass tabular-nums">
            {formatCurrency(order.total)}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-2.5 pt-2 sm:flex-row sm:flex-wrap">
        <LinkButton to={`/track?order=${order.number}`} variant="primary">
            <Radar className="h-4 w-4" aria-hidden="true" />
            Track This Order
          </LinkButton>
        <AddToCalendar
          order={order}
          className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-[6px] border border-line bg-raised px-4 text-sm text-text transition-colors hover:border-brass/60"
        />
        <LinkButton to={`/passport/${order.id}`} variant="secondary">
            <FileText className="h-4 w-4" aria-hidden="true" />
            Chronometer Passport
          </LinkButton>
        <LinkButton to={`/workshop?order=${order.id}`} variant="secondary">
            See It in the Workshop
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </LinkButton>
      </div>
    </Panel>
  );
}

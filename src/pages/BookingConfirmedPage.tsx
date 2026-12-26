import { Link, useParams } from 'react-router';
import { ArrowRight, CheckCircle2, FileText, Radar } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import {
  formatCurrency,
  formatDuration,
  formatUtcDateTime,
} from '../domain/format.ts';
import { Panel } from '../components/ui/Panel.tsx';
import { Button } from '../components/ui/Button.tsx';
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
        <Link to="/book">
          <Button variant="secondary" size="sm">
            Back to Booking
          </Button>
        </Link>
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
          <dt className="text-xs text-muted">Assigned Watchmaker</dt>
          <dd className="mt-0.5 text-text">{order.watchmaker.name}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Scheduled Intake</dt>
          <dd className="mt-0.5 font-mono text-xs text-text tabular-nums">
            {formatUtcDateTime(order.startsAt)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Estimated Completion</dt>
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

      <div className="flex flex-wrap gap-2.5 pt-2">
        <Link to={`/track?order=${order.number}`}>
          <Button variant="primary">
            <Radar className="h-4 w-4" aria-hidden="true" />
            Track Order Live
          </Button>
        </Link>
        <Link to={`/passport/${order.id}`}>
          <Button variant="secondary">
            <FileText className="h-4 w-4" aria-hidden="true" />
            Chronometer Passport
          </Button>
        </Link>
        <Link to={`/workshop?order=${order.id}`}>
          <Button variant="secondary">
            Workshop CRM
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </Link>
      </div>
    </Panel>
  );
}

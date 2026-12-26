import { useEffect, useRef, useState } from 'react';
import { Check, Wrench } from 'lucide-react';
import { useData } from '../../data/DataContext.tsx';
import {
  formatCurrency,
  formatDuration,
  formatUtcDateTime,
} from '../../domain/format.ts';
import { previewWorkImpact } from '../../domain/workRequests.ts';
import type {
  OrderView,
  WorkDecision,
  WorkRequest,
} from '../../domain/types.ts';
import { Button } from '../ui/Button.tsx';
import { RollingMoney } from '../ui/RollingMoney.tsx';

function PendingRequest({
  order,
  request,
  onDecided,
}: {
  order: OrderView;
  request: WorkRequest;
  onDecided: (decision: WorkDecision) => void;
}) {
  const { source, catalog } = useData();
  const [busy, setBusy] = useState<WorkDecision | null>(null);
  const [error, setError] = useState<string | null>(null);

  const impact = previewWorkImpact(
    order,
    request,
    new Date().toISOString(),
    catalog.studioHours,
  );

  const decide = async (decision: WorkDecision) => {
    setBusy(decision);
    setError(null);
    try {
      await source.decideWork(request.id, decision);
      onDecided(decision);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Your answer could not be saved.',
      );
      setBusy(null);
    }
  };

  return (
    <article className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[1.25fr_1fr] lg:gap-10">
      <div>
        <h3 className="font-display text-2xl font-semibold text-text sm:text-3xl">
          {request.serviceName}
        </h3>
        <p className="mt-3 max-w-prose text-sm leading-relaxed text-text/90">
          {request.note}
        </p>
        <p className="mt-3 text-xs text-muted">
          {order.watchmaker.name}, {formatUtcDateTime(request.createdAt)}
        </p>
      </div>

      <div>
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th className="pb-2 font-normal">
                <span className="sr-only">Order</span>
              </th>
              <th className="pb-2 pr-3 font-normal">Agreed</th>
              <th className="pb-2 font-normal">With this work</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line border-y border-line tabular-nums">
            <tr>
              <th className="py-2.5 pr-3 text-xs font-normal text-muted">Total</th>
              <td className="py-2.5 pr-3 font-mono text-muted">
                {formatCurrency(order.total)}
              </td>
              <td className="py-2.5 font-mono font-semibold text-text">
                {formatCurrency(impact.total)}
              </td>
            </tr>
            <tr>
              <th className="py-2.5 pr-3 text-xs font-normal text-muted">Ready</th>
              <td className="py-2.5 pr-3 font-mono text-xs text-muted">
                {formatUtcDateTime(order.endsAt)}
              </td>
              <td className="py-2.5 font-mono text-xs text-text">
                {formatUtcDateTime(impact.endsAt)}
              </td>
            </tr>
          </tbody>
        </table>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Button
            variant="primary"
            className="h-11 sm:flex-1"
            disabled={busy !== null}
            onClick={() => void decide('approved')}
          >
            {busy === 'approved'
              ? 'Saving…'
              : `Approve for ${formatCurrency(impact.totalDelta)}`}
          </Button>
          <Button
            className="h-11 sm:px-6"
            disabled={busy !== null}
            onClick={() => void decide('declined')}
          >
            {busy === 'declined' ? 'Saving…' : 'Decline'}
          </Button>
        </div>
        <p className="mt-2.5 text-xs text-muted">
          Adds {formatDuration(request.minutes)} on the bench. If you decline,
          the order continues as agreed.
        </p>
        {error && (
          <p role="alert" className="mt-2.5 text-xs text-status-cancelled">
            {error}
          </p>
        )}
      </div>
    </article>
  );
}

/** Owner's side of additional work: open questions first, then what was answered. */
export function WorkApproval({ order }: { order: OrderView }) {
  const [lastDecision, setLastDecision] = useState<WorkDecision | null>(null);
  const resultRef = useRef<HTMLParagraphElement>(null);

  // The pressed button disappears with its request, so hand the focus to the outcome
  useEffect(() => {
    if (lastDecision) resultRef.current?.focus({ preventScroll: true });
  }, [lastDecision]);

  const pending = order.workRequests.filter((r) => r.status === 'pending');
  const answered = order.workRequests.filter(
    (r) => r.status === 'approved' || r.status === 'declined',
  );
  if (pending.length === 0 && answered.length === 0) return null;

  return (
    <section
      aria-labelledby="work-approval-title"
      className={`rounded-[10px] border bg-surface ${
        pending.length > 0 ? 'border-brass/60' : 'border-line'
      }`}
    >
      <div className="flex items-center gap-2.5 border-b border-line px-5 py-3.5 sm:px-6">
        <Wrench className="h-4 w-4 shrink-0 text-brass" aria-hidden="true" />
        <h2 id="work-approval-title" className="text-sm font-medium text-text">
          {pending.length > 0
            ? 'Your watchmaker needs your approval'
            : 'Additional work'}
        </h2>
      </div>

      {lastDecision && (
        <p
          ref={resultRef}
          tabIndex={-1}
          role="status"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-5 py-4 text-sm text-text outline-none sm:px-6"
        >
          <Check className="h-4 w-4 text-status-ready" aria-hidden="true" />
          {lastDecision === 'approved' ? (
            <span>
              Approved. New total <RollingMoney value={order.total} />, ready{' '}
              {formatUtcDateTime(order.endsAt)}.
            </span>
          ) : (
            <span>Declined. Your order continues as agreed.</span>
          )}
        </p>
      )}

      <div className="divide-y divide-line">
        {pending.map((request) => (
          <PendingRequest
            key={request.id}
            order={order}
            request={request}
            onDecided={setLastDecision}
          />
        ))}
      </div>

      {answered.length > 0 && (
        <ul
          className={`divide-y divide-line ${pending.length > 0 ? 'border-t border-line' : ''}`}
        >
          {answered.map((request) => (
            <li
              key={request.id}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-3 text-xs sm:px-6"
            >
              <span className="text-sm text-text">{request.serviceName}</span>
              <span className="text-muted">
                <span
                  className={
                    request.status === 'approved' ? 'text-status-ready' : ''
                  }
                >
                  {request.status === 'approved' ? 'Approved' : 'Declined'}
                </span>{' '}
                {formatUtcDateTime(request.decidedAt ?? request.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { useData } from '../../data/DataContext.tsx';
import {
  formatCurrency,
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
    <article className="py-6">
      <h3 className="font-display text-3xl font-medium text-text">
        {request.serviceName}
      </h3>
      <p className="mt-3 max-w-[46ch] text-sm leading-relaxed text-text/85">
        {request.note}
      </p>

      <dl className="mt-5 flex flex-wrap gap-x-10 gap-y-3 font-mono tabular-nums">
        <div>
          <dt className="font-sans text-xs text-muted">Total</dt>
          <dd className="mt-1 text-xl text-text">
            <span className="text-muted">{formatCurrency(order.total)}</span>{' '}
            <span aria-label="becomes">→</span> {formatCurrency(impact.total)}
          </dd>
        </div>
        <div>
          <dt className="font-sans text-xs text-muted">Ready</dt>
          <dd className="mt-1 text-xl text-text">
            {formatUtcDateTime(impact.endsAt)}
          </dd>
        </div>
      </dl>

      <div>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row">
          <Button
            variant="primary"
            className="h-12 px-6"
            disabled={busy !== null}
            onClick={() => void decide('approved')}
          >
            {busy === 'approved'
              ? 'Saving…'
              : `Approve for ${formatCurrency(impact.totalDelta)}`}
          </Button>
          <Button
            variant="ghost"
            className="h-12 px-6"
            disabled={busy !== null}
            onClick={() => void decide('declined')}
          >
            {busy === 'declined' ? 'Saving…' : 'Decline'}
          </Button>
        </div>
        <p className="mt-3 text-xs text-muted">
          If you decline, the order continues as agreed.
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
      className={`border-t pt-5 ${
        pending.length > 0 ? 'border-brass' : 'border-line'
      }`}
    >
      <h2
        id="work-approval-title"
        className={`text-sm font-medium ${pending.length > 0 ? 'text-brass' : 'text-muted'}`}
      >
        {pending.length > 0
          ? `${order.watchmaker.name} needs your approval`
          : 'Additional work'}
      </h2>

      {lastDecision && (
        <p
          ref={resultRef}
          tabIndex={-1}
          role="status"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 py-4 text-sm text-text outline-none"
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
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 text-xs"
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

import { useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';
import { useData } from '../../data/DataContext.tsx';
import {
  formatCurrency,
  formatDuration,
  formatUtcDateTime,
} from '../../domain/format.ts';
import {
  WORK_NOTE_MAX,
  canProposeWork,
  listProposableWork,
  previewWorkImpact,
} from '../../domain/workRequests.ts';
import type { OrderView, WorkRequestStatus } from '../../domain/types.ts';
import { Button } from '../ui/Button.tsx';

const REQUEST_LABELS: Record<WorkRequestStatus, string> = {
  pending: 'Awaiting client',
  approved: 'Approved',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
};

const REQUEST_STYLE: Record<WorkRequestStatus, string> = {
  pending: 'text-brass',
  approved: 'text-status-ready',
  declined: 'text-status-cancelled',
  withdrawn: 'text-muted',
};

/** Workshop's side of additional work. Render with key={order.id}. */
export function WorkRequestsSection({
  order,
  editable,
}: {
  order: OrderView;
  editable: boolean;
}) {
  const { source, catalog } = useData();
  const [selected, setSelected] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canPropose = editable && canProposeWork(order.status);
  if (!canPropose && order.workRequests.length === 0) return null;

  const options = listProposableWork(
    catalog,
    order.watch.watchClass,
    order.items,
    order.workRequests,
  );
  const line = options.find((o) => o.serviceId === selected);
  const impact =
    line &&
    previewWorkImpact(
      order,
      line,
      new Date().toISOString(),
      catalog.studioHours,
    );

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update the request.',
      );
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!line) return;
    const sent = await run(() =>
      source.proposeWork(order.id, {
        serviceId: line.serviceId,
        zoneId: line.zoneId,
        note,
      }),
    );
    if (sent) {
      setSelected('');
      setNote('');
    }
  };

  return (
    <section aria-labelledby="work-requests-title" className="space-y-2">
      <h3
        id="work-requests-title"
        className="text-xs font-medium uppercase tracking-wider text-muted"
      >
        Additional Work
      </h3>

      <div className="divide-y divide-white/[0.06] rounded-[10px] border border-white/[0.06] bg-bg/60">
        {order.workRequests.map((request) => (
          <div key={request.id} className="space-y-1.5 px-3.5 py-3 text-xs">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-text">{request.serviceName}</span>
              <span className="shrink-0 font-mono text-muted tabular-nums">
                {formatCurrency(request.price)} ·{' '}
                {formatDuration(request.minutes)}
              </span>
            </div>
            <p className="leading-relaxed text-muted">{request.note}</p>
            <div className="flex min-h-8 items-center justify-between gap-3">
              <span className={REQUEST_STYLE[request.status]}>
                {REQUEST_LABELS[request.status]}
                {request.decidedAt && (
                  <span className="text-muted">
                    {' '}
                    {formatUtcDateTime(request.decidedAt)}
                  </span>
                )}
              </span>
              {editable && request.status === 'pending' && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  aria-label={`Withdraw request: ${request.serviceName}`}
                  onClick={() => void run(() => source.withdrawWork(request.id))}
                >
                  Withdraw
                </Button>
              )}
            </div>
          </div>
        ))}

        {canPropose && options.length > 0 && (
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="space-y-3 px-3.5 py-3.5 text-xs"
          >
            <label className="block space-y-1.5">
              <span className="block text-muted">Work to propose</span>
              <select
                required
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
                className="w-full rounded-[6px] border border-line bg-raised px-3 py-2 text-sm text-text"
              >
                <option value="">Choose a service</option>
                {options.map((option) => (
                  <option key={option.serviceId} value={option.serviceId}>
                    {option.serviceName}, {formatCurrency(option.price)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="block text-muted">What you found (the client reads this)</span>
              <textarea
                required
                rows={3}
                maxLength={WORK_NOTE_MAX}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Describe the defect and why it should be fixed now"
                className="w-full rounded-[6px] border border-line bg-raised px-3 py-2 text-sm text-text placeholder:text-muted"
              />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-muted tabular-nums">
                {impact
                  ? `If approved: ${formatCurrency(impact.total)}, ready ${formatUtcDateTime(impact.endsAt)}`
                  : ''}
              </span>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={busy || !line || !note.trim()}
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Send to client
              </Button>
            </div>
          </form>
        )}
      </div>

      {error && (
        <p role="alert" className="text-xs text-status-cancelled">
          {error}
        </p>
      )}
    </section>
  );
}

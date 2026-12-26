import { useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { Search } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import {
  findWatchHistories,
  normalizeSerial,
  visitDate,
  type ServiceDue,
  type WatchHistory,
} from '../domain/watchHistory.ts';
import { dueWork, rebookPath } from '../domain/rebook.ts';
import { formatRateSpd, formatUtcDate } from '../domain/format.ts';
import type { OrderView, TimingStage } from '../domain/types.ts';
import { RateTrend } from '../components/history/RateTrend.tsx';
import { Button, LinkButton } from '../components/ui/Button.tsx';
import { Panel } from '../components/ui/Panel.tsx';
import { StatusBadge } from '../components/ui/StatusBadge.tsx';

function DueDate({
  title,
  due,
  missing,
}: {
  title: string;
  due: ServiceDue;
  missing: string;
}) {
  return (
    <div>
      <dt className="text-xs text-muted">{title}</dt>
      {due.state === 'none' && (
        <dd className="mt-1.5 text-sm text-text">{missing}</dd>
      )}
      {due.state === 'in_progress' && (
        <>
          <dd className="mt-1 font-display text-2xl font-semibold text-text">
            In the current order
          </dd>
          <dd className="mt-0.5 text-xs text-muted">
            {due.orderNumber}
            {due.lastAt && `, last done ${formatUtcDate(due.lastAt)}`}
          </dd>
        </>
      )}
      {(due.state === 'due' || due.state === 'planned') && (
        <>
          <dd className="mt-1 font-display text-2xl font-semibold text-text">
            {formatUtcDate(due.dueAt)}
          </dd>
          <dd className="mt-0.5 text-xs text-muted">
            {due.state === 'due' && (
              <span className="text-status-cancelled">Overdue. </span>
            )}
            Last done {formatUtcDate(due.lastAt)}
          </dd>
        </>
      )}
    </div>
  );
}

function rateOf(visit: OrderView, stage: TimingStage): string {
  const reading = visit.timingReadings.find((r) => r.stage === stage);
  return reading ? formatRateSpd(reading.rateSpd) : 'Not measured';
}

function HistoryView({ history }: { history: WatchHistory }) {
  const latest = history.visits[0];
  const due = dueWork(history);
  // While the watch is with us there is nothing to book
  const canBook = history.visits.every((v) => v.status === 'delivered');

  return (
    <div className="space-y-6">
      <Panel className="p-5 sm:p-6">
        <h2 className="font-display text-3xl font-semibold text-text sm:text-4xl">
          {history.brand} {history.model}
        </h2>
        <p className="mt-1 font-mono text-xs text-muted">
          Serial {history.serial}
          {history.reference && ` · Ref. ${history.reference}`}
        </p>
        <div className="mt-5 flex flex-col gap-5 border-t border-line pt-5 sm:flex-row sm:items-end sm:justify-between">
          <dl className="grid gap-5 sm:grid-cols-2 sm:gap-12">
            <DueDate
              title="Next full service"
              due={history.fullService}
              missing="No full service on record here"
            />
            <DueDate
              title="Next water-resistance check"
              due={history.waterTest}
              missing="No check on record here"
            />
          </dl>
          {canBook && (
            <LinkButton
              to={rebookPath(latest, due)}
              variant={due.length > 0 ? 'primary' : 'secondary'}
              className="w-full sm:w-auto"
            >
              {due.length > 0 ? 'Book a service' : 'Book again'}
            </LinkButton>
          )}
        </div>
      </Panel>

      {history.ratePoints.length >= 2 && (
        <Panel className="p-5 sm:p-6">
          <h3 className="text-sm font-medium text-text">
            Daily rate, seconds per day
          </h3>
          <p className="mb-4 mt-1 text-xs text-muted">
            The dashed line is perfect time. Below it the watch runs slow.
          </p>
          <RateTrend points={history.ratePoints} />
        </Panel>
      )}

      <section aria-labelledby="visits-title">
        <h3 id="visits-title" className="mb-3 text-sm font-medium text-text">
          {history.visits.length === 1
            ? '1 visit'
            : `${history.visits.length} visits`}
        </h3>
        <Panel>
          <ol className="divide-y divide-line">
            {history.visits.map((visit) => (
              <li
                key={visit.id}
                className="grid gap-4 p-5 sm:grid-cols-[9rem_1fr_auto] sm:gap-8 sm:px-6"
              >
                <div>
                  <div className="text-sm text-text">
                    {formatUtcDate(visitDate(visit))}
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-muted">
                    {visit.number}
                  </div>
                  {visit.status !== 'delivered' && (
                    <div className="mt-2">
                      <StatusBadge status={visit.status} />
                    </div>
                  )}
                </div>
                <ul className="space-y-1 text-sm text-text">
                  {visit.items.map((item) => (
                    <li key={item.id}>{item.serviceName}</li>
                  ))}
                </ul>
                <dl className="grid grid-cols-2 gap-6 text-xs sm:min-w-56">
                  {(['before', 'after'] as const).map((stage) => (
                    <div key={stage}>
                      <dt className="text-muted">
                        {stage === 'before' ? 'Before' : 'After'}
                      </dt>
                      <dd className="mt-1 whitespace-nowrap font-mono text-text tabular-nums">
                        {rateOf(visit, stage)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ol>
        </Panel>
      </section>
    </div>
  );
}

export function WatchHistoryPage() {
  const { orders, loading } = useData();
  const [searchParams, setSearchParams] = useSearchParams();
  const serial = searchParams.get('serial') ?? '';
  const [input, setInput] = useState(serial);
  const [picked, setPicked] = useState<string | null>(null);

  const histories = useMemo(
    () => findWatchHistories(orders, serial, new Date().toISOString()),
    [orders, serial],
  );
  const history = histories.find((h) => h.key === picked) ?? histories[0];

  // The demo watch with the longest record, so a visitor can try the page in one click
  const example = useMemo(() => {
    const count = new Map<string, number>();
    for (const { status, watch } of orders) {
      if (status === 'cancelled' || !watch.serial) continue;
      count.set(watch.serial, (count.get(watch.serial) ?? 0) + 1);
    }
    return [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  }, [orders]);

  const show = (value: string) => {
    setInput(value);
    setPicked(null);
    setSearchParams(value.trim() ? { serial: value.trim() } : {});
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    show(input);
  };

  return (
    <div className="space-y-7">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-xl">
          <h1 className="font-display text-3xl font-semibold text-text sm:text-5xl">
            Service History
          </h1>
          <p className="mt-2.5 text-sm text-muted">
            Enter the serial number engraved on the caseback or between the
            lugs. You will see every visit to our bench and when the next
            service is due. Owner details are never shown.
          </p>
        </div>
        <form
          onSubmit={handleSubmit}
          className="flex w-full max-w-md items-center gap-2"
        >
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Serial number"
              aria-label="Watch serial number"
              autoComplete="off"
              className="h-11 w-full rounded-[6px] border border-line bg-surface pl-9 pr-3 font-mono text-sm text-text placeholder:text-muted"
            />
          </div>
          <Button type="submit" variant="primary" className="h-11 px-5">
            Show
          </Button>
        </form>
      </div>

      {histories.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          This number belongs to more than one watch:
          {histories.map((h) => (
            <Button
              key={h.key}
              size="sm"
              variant={h === history ? 'primary' : 'secondary'}
              aria-pressed={h === history}
              onClick={() => setPicked(h.key)}
            >
              {h.brand} {h.model}
            </Button>
          ))}
        </div>
      )}

      {loading ? (
        <p className="py-8 text-sm text-muted">Loading service history…</p>
      ) : history ? (
        <HistoryView key={history.key} history={history} />
      ) : (
        <Panel className="space-y-4 p-6 sm:p-8">
          <p className="text-sm text-text">
            {normalizeSerial(serial)
              ? `We have no visits on record for ${serial}. Check the number, or ask the workshop to add it to your order.`
              : 'No watch selected yet.'}
          </p>
          {example && (
            <Button onClick={() => show(example)}>
              Try the demo watch {example}
            </Button>
          )}
        </Panel>
      )}
    </div>
  );
}

import { useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  FileText,
  Search,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import {
  BOARD_STATUSES,
  type OrderStatus,
} from '../domain/types.ts';
import { canClientChange } from '../domain/clientChanges.ts';
import {
  ORDER_STATUS_LABELS,
  formatCurrency,
  formatDuration,
  formatRateSpd,
  formatUtcDateTime,
} from '../domain/format.ts';
import { WatchSchematic2D } from '../components/watch/WatchSchematic2D.tsx';
import { BookingChange } from '../components/track/BookingChange.tsx';
import { WorkApproval } from '../components/track/WorkApproval.tsx';
import { Panel } from '../components/ui/Panel.tsx';
import { StatusBadge } from '../components/ui/StatusBadge.tsx';
import { Button } from '../components/ui/Button.tsx';

const STAGE_NOTES: Record<OrderStatus, string> = {
  received:
    'Logged into the vault safe with macro intake inspection awaiting watchmaker bench assignment.',
  diagnostics:
    'Baseline Witschi timegrapher trace, amplitude measurement, and caseback inspection underway.',
  in_service:
    'Calibre disassembled to the mainplate; ultrasonic bath, jewel lubrication, and case work in progress.',
  timing_test:
    'Reassembled calibre undergoing 5-position chronometer stability & 10 ATM pressure verification.',
  ready:
    'Final timing tolerance passed. Chronometer Passport issued and timepiece ready for handoff.',
  delivered:
    'Delivered to owner with active 24-month international mechanical service warranty.',
  cancelled:
    'This service order was cancelled prior to bench completion.',
};

const MARK_KIND_LABELS: Record<string, string> = {
  scratch: 'Scratch',
  dent: 'Dent',
  lume_wear: 'Lume wear',
  moisture: 'Dust / Moisture',
};

export function TrackOrderPage() {
  const { catalog, orders, loading } = useData();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialQuery = searchParams.get('order') ?? '';
  const [inputValue, setInputValue] = useState(initialQuery);

  // Quick-pick orders: those with a question to the owner first, then the most recent.
  // Answered requests keep their place so the page does not jump to another order.
  const sampleOrders = useMemo(() => {
    const active = orders.filter((o) => o.status !== 'cancelled');
    const asked = (o: (typeof orders)[number]) => o.workRequests.length > 0;
    return [
      ...active.filter(asked),
      ...active.filter((o) => !asked(o)),
    ].slice(0, 5);
  }, [orders]);

  const activeQuery = (searchParams.get('order') ?? sampleOrders[0]?.number ?? '')
    .trim()
    .toLowerCase();

  const matchedOrder = useMemo(() => {
    if (!activeQuery) return null;
    const digitsOnly = activeQuery.replace(/^cs-/, '');
    return (
      orders.find(
        (o) =>
          o.number.toLowerCase() === activeQuery ||
          o.id.toLowerCase() === activeQuery ||
          o.number.toLowerCase() === `cs-${digitsOnly}`,
      ) ?? null
    );
  }, [orders, activeQuery]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = inputValue.trim();
    if (cleaned) {
      setSearchParams({ order: cleaned.toUpperCase() });
    }
  };

  const selectSample = (orderNum: string) => {
    setInputValue(orderNum);
    setSearchParams({ order: orderNum });
  };

  if (loading) {
    return (
      <div className="py-12 text-sm text-muted">
        Loading atelier order tracker…
      </div>
    );
  }

  const beforeTiming = matchedOrder?.timingReadings.find(
    (r) => r.stage === 'before',
  );
  const afterTiming = matchedOrder?.timingReadings.find(
    (r) => r.stage === 'after',
  );
  const matchedClass = matchedOrder
    ? catalog.watchClasses.find((w) => w.id === matchedOrder.watch.watchClass)
    : null;
  const currentStageIdx = matchedOrder
    ? BOARD_STATUSES.indexOf(matchedOrder.status)
    : -1;
  const coscPassed =
    afterTiming !== undefined &&
    Math.abs(afterTiming.rateSpd) <= 5 &&
    afterTiming.beatErrorMs <= 0.6;

  return (
    <div className="space-y-7">
      {/* Header & Order Lookup Bar */}
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-xl">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-brass">
            Live Atelier Telemetry
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold text-text sm:text-5xl">
            Track Your Timepiece
          </h1>
          <p className="mt-2.5 text-sm text-muted">
            Enter your service order number (e.g.{' '}
            <code className="font-mono text-brass">CS-1035</code>) to inspect
            real-time bench progress, 2D intake defect pins, and Witschi
            timegrapher readings synced directly from the workshop.
          </p>
          <Link
            to="/history"
            className="mt-2 inline-block text-sm text-brass underline underline-offset-4"
          >
            Look up a watch by serial number
          </Link>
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
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Order number (e.g. CS-1035)…"
              aria-label="Service order number"
              className="h-11 w-full rounded-[6px] border border-line bg-surface pl-9 pr-3 font-mono text-sm text-text placeholder:text-muted"
            />
          </div>
          <Button type="submit" variant="primary" className="h-11 px-5">
            Track
          </Button>
        </form>
      </div>

      {/* Quick Demo Order Chips */}
      {sampleOrders.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] uppercase tracking-wider text-muted mr-1">
            Demo session orders:
          </span>
          {sampleOrders.map((ord) => {
            const active = matchedOrder?.id === ord.id;
            return (
              <button
                key={ord.id}
                type="button"
                onClick={() => selectSample(ord.number)}
                className={`inline-flex items-center gap-2 rounded-[6px] border px-3 py-1.5 text-xs transition-colors cursor-pointer ${
                  active
                    ? 'border-brass bg-brass text-bg font-medium'
                    : 'border-line bg-surface text-muted hover:border-brass/50 hover:text-text'
                }`}
              >
                <span className="font-mono tabular-nums">{ord.number}</span>
                <span className="opacity-70">·</span>
                <span className="truncate max-w-[140px]">
                  {ord.watch.brand}
                </span>
                {ord.workRequests.some((r) => r.status === 'pending') && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-bg' : 'bg-brass'}`}
                  >
                    <span className="sr-only">needs your approval</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {!matchedOrder ? (
        <Panel className="p-8 text-center space-y-3">
          <p className="font-display text-2xl text-text">
            Order &ldquo;{searchParams.get('order')}&rdquo; not found
          </p>
          <p className="text-sm text-muted max-w-md mx-auto">
            Verify the order code on your booking confirmation or pick one of
            the active demo orders above.
          </p>
        </Panel>
      ) : (
        <div className="space-y-6">
          <WorkApproval key={matchedOrder.id} order={matchedOrder} />

          {/* Primary Status & Watch Summary Banner */}
          <Panel className="p-6 space-y-6">
            <div className="flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono text-sm font-semibold text-brass tabular-nums">
                    {matchedOrder.number}
                  </span>
                  <StatusBadge status={matchedOrder.status} />
                  {coscPassed && (
                    <span className="inline-flex items-center gap-1 rounded-[6px] border border-status-ready/35 bg-status-ready/10 px-2 py-0.5 font-mono text-[11px] text-status-ready">
                      <Award className="h-3 w-3" aria-hidden="true" />
                      COSC Certified
                    </span>
                  )}
                </div>
                <h2 className="mt-2 font-display text-3xl font-semibold text-text sm:text-4xl">
                  {matchedOrder.watch.brand} {matchedOrder.watch.model}
                </h2>
                <p className="mt-1 font-mono text-xs text-muted">
                  {matchedOrder.watch.reference
                    ? `Ref. ${matchedOrder.watch.reference} · `
                    : ''}
                  {matchedClass?.name ?? matchedOrder.watch.watchClass} (
                  {matchedClass?.caseMm ?? 40}
                  mm) · Owner: {matchedOrder.client.name}
                </p>
                {matchedOrder.watch.serial && (
                  <p className="mt-1.5 text-xs">
                    <span className="font-mono text-muted">
                      Serial {matchedOrder.watch.serial}
                    </span>{' '}
                    <Link
                      to={`/history?serial=${encodeURIComponent(matchedOrder.watch.serial)}`}
                      className="ml-1 text-brass underline underline-offset-4"
                    >
                      Service history
                    </Link>
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <Link to={`/passport/${matchedOrder.id}`}>
                  <Button variant="primary" size="sm" className="h-10 px-4">
                    <FileText className="h-4 w-4" aria-hidden="true" />
                    Chronometer Passport
                  </Button>
                </Link>
                <Link to={`/workshop?order=${matchedOrder.id}`}>
                  <Button variant="secondary" size="sm" className="h-10 px-3.5">
                    Open in Workshop CRM
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </Link>
              </div>
            </div>

            {/* 6-Stage Horological Progress Stepper */}
            {matchedOrder.status !== 'cancelled' ? (
              <div className="space-y-4">
                <ol
                  aria-label="Service progress stages"
                  className="grid gap-2.5 sm:grid-cols-6"
                >
                  {BOARD_STATUSES.map((st, idx) => {
                    const done = idx < currentStageIdx;
                    const current = idx === currentStageIdx;
                    return (
                      <li
                        key={st}
                        className={`rounded-[8px] border p-3 transition-colors ${
                          current
                            ? 'border-brass bg-brass-soft/45'
                            : done
                              ? 'border-status-ready/35 bg-raised/70'
                              : 'border-line/70 bg-bg/50 opacity-60'
                        }`}
                      >
                        <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider">
                          <span
                            className={
                              current
                                ? 'text-brass font-semibold'
                                : done
                                  ? 'text-status-ready'
                                  : 'text-muted'
                            }
                          >
                            0{idx + 1}
                          </span>
                          {done && (
                            <CheckCircle2
                              className="h-3.5 w-3.5 text-status-ready"
                              aria-hidden="true"
                            />
                          )}
                          {current && (
                            <span className="h-2 w-2 rounded-full bg-brass" />
                          )}
                        </div>
                        <div className="mt-1.5 text-xs font-medium text-text">
                          {ORDER_STATUS_LABELS[st]}
                        </div>
                      </li>
                    );
                  })}
                </ol>

                <div className="rounded-[8px] border border-line bg-bg/80 px-4 py-3 text-xs text-text/90 flex items-start gap-2.5">
                  <Clock
                    className="mt-0.5 h-4 w-4 shrink-0 text-brass"
                    aria-hidden="true"
                  />
                  <div>
                    <span className="font-semibold text-brass">
                      Current Bench Note:{' '}
                    </span>
                    {canClientChange(matchedOrder, new Date().toISOString())
                      ? matchedOrder.handoffMode === 'studio'
                        ? 'Your booking is confirmed. Please bring the watch to the studio at the scheduled time.'
                        : 'Your booking is confirmed. The courier will collect the watch for the scheduled time.'
                      : STAGE_NOTES[matchedOrder.status]}
                    {matchedOrder.notes && (
                      <span className="block mt-1 text-muted">
                        Watchmaker log: &ldquo;{matchedOrder.notes}&rdquo;
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-[8px] border border-status-cancelled/40 bg-status-cancelled/10 p-4 text-xs text-status-cancelled">
                {STAGE_NOTES.cancelled}
              </div>
            )}

            {/* Schedule & Watchmaker Metadata */}
            <dl className="grid gap-4 border-t border-line pt-4 sm:grid-cols-4 text-xs">
              <div>
                <dt className="text-muted">Assigned Master Watchmaker</dt>
                <dd className="mt-1 flex items-center gap-1.5 font-medium text-text">
                  <UserCheck
                    className="h-3.5 w-3.5 text-brass"
                    aria-hidden="true"
                  />
                  {matchedOrder.watchmaker.name}
                </dd>
                <dd className="mt-0.5 text-[11px] text-muted">
                  {matchedOrder.watchmaker.title}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Scheduled Intake (UTC)</dt>
                <dd className="mt-1 font-mono text-text tabular-nums">
                  {formatUtcDateTime(matchedOrder.startsAt)}
                </dd>
                <dd className="mt-0.5 text-[11px] text-muted">
                  {matchedOrder.handoffMode === 'studio'
                    ? 'In-studio drop-off'
                    : 'Insured armored courier'}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Target Completion (UTC)</dt>
                <dd className="mt-1 font-mono text-brass tabular-nums">
                  {formatUtcDateTime(matchedOrder.endsAt)}
                </dd>
                <dd className="mt-0.5 font-mono text-[11px] text-muted">
                  Bench time: {formatDuration(matchedOrder.totalMinutes)}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Warranty Coverage</dt>
                <dd className="mt-1 flex items-center gap-1.5 font-medium text-text">
                  <ShieldCheck
                    className="h-3.5 w-3.5 text-status-ready"
                    aria-hidden="true"
                  />
                  24-Month Atelier Guarantee
                </dd>
                <dd className="mt-0.5 text-[11px] text-muted">
                  Covers all serviced assemblies &amp; seals
                </dd>
              </div>
            </dl>

            <BookingChange
              key={matchedOrder.id}
              order={matchedOrder}
              onBeforeCancel={() => selectSample(matchedOrder.number)}
            />
          </Panel>

          {/* Bottom 2-Column Inspection Details: 2D Defect Map + Timegrapher & Scope */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Left: 2D Intake Defect Map */}
            <Panel className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-text">
                    Intake Case &amp; Crystal Inspection Map
                  </h3>
                  <p className="text-xs text-muted">
                    Micro-defects recorded under 10× optics upon arrival.
                  </p>
                </div>
                <span className="rounded-[6px] border border-line bg-raised px-2.5 py-1 font-mono text-xs text-muted tabular-nums">
                  {matchedOrder.intakeMarks.length} mark(s)
                </span>
              </div>

              <WatchSchematic2D
                watchClass={matchedOrder.watch.watchClass}
                marks={matchedOrder.intakeMarks}
                interactive={false}
              />

              {matchedOrder.intakeMarks.length === 0 ? (
                <p className="text-xs text-muted">
                  No external case or crystal defects logged during intake.
                </p>
              ) : (
                <ol className="space-y-1.5 text-xs">
                  {matchedOrder.intakeMarks.map((m, i) => (
                    <li
                      key={m.id}
                      className="flex items-start gap-2 rounded-[6px] border border-line/70 bg-bg/70 px-3 py-2"
                    >
                      <span className="font-mono font-semibold text-status-cancelled">
                        #{i + 1}
                      </span>
                      <span className="font-medium text-text">
                        {MARK_KIND_LABELS[m.kind] ?? m.kind}:
                      </span>
                      <span className="text-muted">
                        {m.note || 'Logged on schematic'}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </Panel>

            {/* Right: Before/After Timegrapher Telemetry + Itemized Statement */}
            <div className="space-y-6">
              <Panel className="p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-text">
                      Witschi Timegrapher Telemetry
                    </h3>
                    <p className="text-xs text-muted">
                      Baseline intake vs post-regulation chronometer test.
                    </p>
                  </div>
                  {afterTiming ? (
                    <span className="font-mono text-xs text-status-ready">
                      Final test logged
                    </span>
                  ) : (
                    <span className="font-mono text-xs text-brass">
                      Awaiting final test
                    </span>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs tabular-nums">
                    <thead className="border-b border-line text-[10px] uppercase tracking-wider text-muted">
                      <tr>
                        <th className="py-2 pr-3">Stage</th>
                        <th className="py-2 px-2">Rate</th>
                        <th className="py-2 px-2">Amplitude</th>
                        <th className="py-2 px-2">Beat Error</th>
                        <th className="py-2 pl-2 text-right">Pressure</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line/60">
                      <tr>
                        <td className="py-2.5 pr-3 text-muted">
                          Before Service
                        </td>
                        <td className="py-2.5 px-2 text-status-cancelled">
                          {beforeTiming
                            ? formatRateSpd(beforeTiming.rateSpd)
                            : 'Pending'}
                        </td>
                        <td className="py-2.5 px-2 text-text">
                          {beforeTiming
                            ? `${beforeTiming.amplitudeDeg}°`
                            : '—'}
                        </td>
                        <td className="py-2.5 px-2 text-text">
                          {beforeTiming
                            ? `${beforeTiming.beatErrorMs.toFixed(1)} ms`
                            : '—'}
                        </td>
                        <td className="py-2.5 pl-2 text-right text-muted">
                          {beforeTiming ? `${beforeTiming.waterAtm} ATM` : '—'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 pr-3 text-brass font-medium">
                          After Overhaul
                        </td>
                        <td className="py-2.5 px-2 text-status-ready font-semibold">
                          {afterTiming
                            ? formatRateSpd(afterTiming.rateSpd)
                            : 'In progress'}
                        </td>
                        <td className="py-2.5 px-2 text-text">
                          {afterTiming ? `${afterTiming.amplitudeDeg}°` : '—'}
                        </td>
                        <td className="py-2.5 px-2 text-text">
                          {afterTiming
                            ? `${afterTiming.beatErrorMs.toFixed(1)} ms`
                            : '—'}
                        </td>
                        <td className="py-2.5 pl-2 text-right text-brass">
                          {afterTiming ? `${afterTiming.waterAtm} ATM` : '—'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </Panel>

              <Panel className="p-5 space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-muted">
                  Authorized Service Operations
                </div>
                <ul className="divide-y divide-line/70 text-sm">
                  {matchedOrder.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between py-2"
                    >
                      <span className="text-text">{item.serviceName}</span>
                      <span className="font-mono text-xs text-muted tabular-nums">
                        {formatCurrency(item.price)} ·{' '}
                        {formatDuration(item.minutes)}
                      </span>
                    </li>
                  ))}
                </ul>

                {matchedOrder.discountPct > 0 && (
                  <div className="flex items-center justify-between border-t border-line/60 pt-2 text-xs text-muted">
                    <span>Atelier Courtesy ({matchedOrder.discountPct}%)</span>
                    <span className="font-mono tabular-nums">
                      -{formatCurrency(matchedOrder.subtotal - matchedOrder.total)}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-line pt-3">
                  <span className="text-sm font-medium text-text">
                    Order Total
                  </span>
                  <span className="font-mono text-lg font-semibold text-brass tabular-nums">
                    {formatCurrency(matchedOrder.total)}
                  </span>
                </div>
              </Panel>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

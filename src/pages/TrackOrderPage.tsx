import { useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  Search,
} from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import {
  BOARD_STATUSES,
  type OrderStatus,
  type ZoneId,
} from '../domain/types.ts';
import { canClientChange } from '../domain/clientChanges.ts';
import {
  ORDER_STATUS_LABELS,
  formatCurrency,
  formatDuration,
  formatRateSpd,
  formatUtcDateTime,
} from '../domain/format.ts';
import { WatchViewer3D } from '../components/watch/WatchViewer3D.tsx';
import { getDefaultEditionForClass } from '../components/watch/watchEditions.ts';
import { WatchSchematic2D } from '../components/watch/WatchSchematic2D.tsx';
import { AddToCalendar } from '../components/track/AddToCalendar.tsx';
import { rebookPath } from '../domain/rebook.ts';
import { BookingChange } from '../components/track/BookingChange.tsx';
import { WorkApproval } from '../components/track/WorkApproval.tsx';

const STAGE_NOTES: Record<OrderStatus, string> = {
  received:
    'Your watch is logged, photographed and stored in the safe until its bench time.',
  diagnostics:
    'The watchmaker is measuring how it runs and checking the case and movement.',
  in_service:
    'The movement is apart. Parts are being cleaned, oiled and refitted.',
  timing_test:
    'The watch is back together and being timed in five positions and pressure tested.',
  ready:
    'All tests passed. The service passport is ready and you can collect your watch.',
  delivered:
    'Your watch is back with you, with a 24-month service warranty.',
  cancelled:
    'This order was cancelled before the work was finished.',
};

const STAGE_HEADLINES: Record<OrderStatus, string> = {
  received: 'Booked in.',
  diagnostics: 'Being examined.',
  in_service: 'Taken apart.',
  timing_test: 'Back together.',
  ready: 'Ready for you.',
  delivered: 'Back with you.',
  cancelled: 'Cancelled.',
};

const NO_ZONES: readonly ZoneId[] = [];

const MARK_KIND_LABELS: Record<string, string> = {
  scratch: 'Scratch',
  dent: 'Dent',
  lume_wear: 'Lume wear',
  moisture: 'Dust / Moisture',
};

export function TrackOrderPage() {
  const { orders, loading } = useData();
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
  // Parts the owner has a question about glow; otherwise nothing is highlighted
  const askedZones: readonly ZoneId[] =
    matchedOrder?.workRequests.flatMap((r) =>
      r.status === 'pending' && r.zoneId ? [r.zoneId] : [],
    ) ?? NO_ZONES;
  const currentStageIdx = matchedOrder
    ? BOARD_STATUSES.indexOf(matchedOrder.status)
    : -1;

  const quietLink =
    'inline-flex h-11 items-center text-text underline decoration-line underline-offset-8 transition-colors hover:text-brass hover:decoration-brass';
  const demoOrders = (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
      <span className="text-muted">Demo orders</span>
      {sampleOrders.map((ord) => (
        <button
          key={ord.id}
          type="button"
          onClick={() => {
            selectSample(ord.number);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          aria-pressed={matchedOrder?.id === ord.id}
          className={`h-11 cursor-pointer font-mono transition-colors ${
            matchedOrder?.id === ord.id
              ? 'text-brass'
              : 'text-muted hover:text-text'
          }`}
        >
          {ord.number}
        </button>
      ))}
    </div>
  );

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <h1 className="font-display text-2xl font-medium text-text">
          Track an order
        </h1>
        <form
          onSubmit={handleSubmit}
          className="flex w-full items-center gap-1 border-b border-line focus-within:border-brass sm:w-72"
        >
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder="Order number"
            aria-label="Service order number"
            className="h-11 min-w-0 flex-1 bg-transparent font-mono text-sm text-text outline-none placeholder:font-sans placeholder:text-muted"
          />
          <button
            type="submit"
            aria-label="Track"
            className="grid h-11 w-11 cursor-pointer place-items-center text-muted hover:text-brass"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      </div>

      {!matchedOrder ? (
        <div className="py-24">
          <p className="font-display text-5xl font-medium text-text">
            No order &ldquo;{searchParams.get('order')}&rdquo;
          </p>
          <p className="mt-4 text-sm text-muted">
            Check the number in your booking confirmation or open a demo order.
          </p>
          <div className="mt-6">
            {demoOrders}
          </div>
        </div>
      ) : (
        <>
          {/* The watch as it is right now: apart on the bench or back in its case */}
          <section
            aria-label="Order status"
            className="grid items-center lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-10"
          >
            <div className="order-2 pb-10 lg:order-1 lg:py-10">
              <p className="text-sm text-muted">
                <span className="font-mono text-text">{matchedOrder.number}</span>
                <span className="mx-2.5" aria-hidden="true">
                  /
                </span>
                {matchedOrder.watch.brand} {matchedOrder.watch.model}
              </p>
              <h2 className="mt-4 font-display text-6xl font-medium leading-[0.92] tracking-[-0.02em] text-text sm:text-7xl xl:text-8xl">
                {STAGE_HEADLINES[matchedOrder.status]}
              </h2>
              <p className="mt-5 max-w-[42ch] text-base leading-relaxed text-text/80">
                {canClientChange(matchedOrder, new Date().toISOString())
                  ? matchedOrder.handoffMode === 'studio'
                    ? 'Your booking is confirmed. Please bring the watch to the studio at the scheduled time.'
                    : 'Your booking is confirmed. The courier will collect the watch for the scheduled time.'
                  : STAGE_NOTES[matchedOrder.status]}
              </p>
              <div className="mt-8 max-w-lg">
                <WorkApproval key={matchedOrder.id} order={matchedOrder} />
              </div>
            </div>

            <div className="order-1 lg:order-2">
              <WatchViewer3D
                key={matchedOrder.id}
                watchClass={matchedOrder.watch.watchClass}
                editionId={
                  getDefaultEditionForClass(matchedOrder.watch.watchClass).id
                }
                selectedZones={askedZones}
                exploded={matchedOrder.status === 'in_service'}
                stageClassName="h-[340px] lg:h-[max(520px,calc(100vh-15rem))]"
              />
            </div>
          </section>

          {matchedOrder.status !== 'cancelled' && (
            <ol
              aria-label="Service progress stages"
              className="grid grid-cols-6 gap-1 sm:gap-2"
            >
              {BOARD_STATUSES.map((st, idx) => {
                const current = idx === currentStageIdx;
                return (
                  <li key={st} aria-current={current ? 'step' : undefined}>
                    <div
                      className={`h-0.5 ${idx <= currentStageIdx ? 'bg-brass' : 'bg-line'}`}
                    />
                    <div
                      className={`mt-3 text-xs sm:text-sm ${
                        current
                          ? 'font-medium whitespace-nowrap text-text'
                          : `text-muted max-sm:sr-only ${idx > currentStageIdx ? 'opacity-70' : ''}`
                      }`}
                    >
                      {ORDER_STATUS_LABELS[st]}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          <div className="mt-12 space-y-8">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-8 text-sm lg:grid-cols-4">
              <div>
                <dt className="text-xs text-muted">Watchmaker</dt>
                <dd className="mt-1.5 text-text">
                  {matchedOrder.watchmaker.name}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">
                  {matchedOrder.handoffMode === 'studio'
                    ? 'Studio drop-off'
                    : 'Courier pickup'}
                </dt>
                <dd className="mt-1.5 text-text tabular-nums">
                  {formatUtcDateTime(matchedOrder.startsAt)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Ready</dt>
                <dd className="mt-1.5 text-text tabular-nums">
                  {formatUtcDateTime(matchedOrder.endsAt)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Warranty</dt>
                <dd className="mt-1.5 text-text">24 months from delivery</dd>
              </div>
            </dl>

            {matchedOrder.notes && (
              <p className="max-w-[70ch] text-sm text-muted">
                Watchmaker&rsquo;s note: {matchedOrder.notes}
              </p>
            )}

            <div className="flex flex-wrap gap-x-8 gap-y-1 text-sm">
              <AddToCalendar
                order={matchedOrder}
                className={`${quietLink} cursor-pointer gap-2`}
              />
              {matchedOrder.status === 'delivered' && (
                <Link to={rebookPath(matchedOrder)} className={quietLink}>
                  Book again
                </Link>
              )}
              <Link to={`/passport/${matchedOrder.id}`} className={quietLink}>
                Service passport
              </Link>
              {matchedOrder.watch.serial && (
                <Link
                  to={`/history?serial=${encodeURIComponent(matchedOrder.watch.serial)}`}
                  className={quietLink}
                >
                  Service history
                </Link>
              )}
              <Link
                to={`/workshop?order=${matchedOrder.id}`}
                className={quietLink}
              >
                See it in the workshop
              </Link>
            </div>

            <BookingChange
              key={matchedOrder.id}
              order={matchedOrder}
              onBeforeCancel={() => selectSample(matchedOrder.number)}
            />
          </div>

          {/* Bottom 2-Column Inspection Details: 2D Defect Map + Timegrapher & Scope */}
          <div className="mt-16 grid grid-cols-1 gap-x-16 gap-y-14 lg:grid-cols-2">
            {/* Left: 2D Intake Defect Map */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-3xl font-medium text-text">
                    Condition on arrival
                  </h3>
                  <p className="text-xs text-muted">
                    Every mark is noted before the case is opened.
                  </p>
                </div>
                <span className="shrink-0 whitespace-nowrap rounded-[6px] border border-line bg-raised px-2.5 py-1 font-mono text-xs text-muted tabular-nums">
                  {matchedOrder.intakeMarks.length}{' '}
                  {matchedOrder.intakeMarks.length === 1 ? 'mark' : 'marks'}
                </span>
              </div>

              <WatchSchematic2D
                watchClass={matchedOrder.watch.watchClass}
                marks={matchedOrder.intakeMarks}
                interactive={false}
                borderless
              />

              {matchedOrder.intakeMarks.length === 0 ? (
                <p className="text-xs text-muted">
                  No marks on the case or crystal.
                </p>
              ) : (
                <ol className="space-y-1.5 text-xs">
                  {matchedOrder.intakeMarks.map((m, i) => (
                    <li
                      key={m.id}
                      className="flex items-start gap-2 border-t border-line py-2.5"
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
            </div>

            {/* Right: Before/After Timegrapher Telemetry + Itemized Statement */}
            <div className="space-y-14">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-3xl font-medium text-text">
                      Timing Test
                    </h3>
                    <p className="text-xs text-muted">
                      How the watch ran when it arrived and after the work.
                    </p>
                  </div>
                  {afterTiming ? (
                    <span className="shrink-0 font-mono text-xs text-status-ready">
                      Final test logged
                    </span>
                  ) : (
                    <span className="shrink-0 font-mono text-xs text-brass">
                      Test pending
                    </span>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs tabular-nums">
                    <thead className="border-b border-line text-[11px] uppercase text-muted sm:tracking-wider">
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
                          Before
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
                          After
                        </td>
                        <td
                          className={`px-2 py-2.5 ${afterTiming ? 'font-semibold text-status-ready' : 'text-muted'}`}
                        >
                          {afterTiming
                            ? formatRateSpd(afterTiming.rateSpd)
                            : 'Pending'}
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
              </div>

              <div className="space-y-3">
                <h3 className="font-display text-3xl font-medium text-text">
                  Agreed work
                </h3>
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
                    <span>Package discount ({matchedOrder.discountPct}%)</span>
                    <span className="font-mono tabular-nums">
                      -{formatCurrency(matchedOrder.subtotal - matchedOrder.total)}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-line pt-3">
                  <span className="text-sm font-medium text-text">
                    Order Total
                  </span>
                  <span className="font-mono text-2xl font-medium text-text tabular-nums">
                    {formatCurrency(matchedOrder.total)}
                  </span>
                </div>
              </div>
            </div>
          </div>
          <div className="mt-20 border-t border-line pt-6">{demoOrders}</div>
        </>
      )}
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Download } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import type { AttentionKind } from '../domain/attention.ts';
import { buildBenchSchedule } from '../domain/benchSchedule.ts';
import { buildOrdersCsv, triggerCsvDownload } from '../domain/csvExport.ts';
import {
  ORDER_STATUS_LABELS,
  formatCurrency,
  formatDuration,
  formatPercent,
  formatUtcDateTime,
} from '../domain/format.ts';
import {
  attentionList,
  meanDeviation,
  nextDropOffs,
  runningRevenue,
  stageSummary,
  timingResults,
  weeklyRevenue,
} from '../domain/overview.ts';
import { RATE_TARGET } from '../domain/passport.ts';
import { formatUtcDateKey } from '../domain/schedule.ts';
import type { OrderStatus, OrderView } from '../domain/types.ts';
import { AccuracyResults } from '../components/workshop/AccuracyResults.tsx';
import { OrderDrawer } from '../components/workshop/OrderDrawer.tsx';
import { RevenueChart } from '../components/workshop/RevenueChart.tsx';
import { WeeklyRevenue } from '../components/workshop/WeeklyRevenue.tsx';
import { WeekLoad } from '../components/workshop/WeekLoad.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Panel } from '../components/ui/Panel.tsx';
import { RollingMoney } from '../components/ui/RollingMoney.tsx';

const HALF_YEAR_WEEKS = 26;
const RESULTS_SHOWN = 6;
const ATTENTION_SHOWN = 3;
const ARRIVING_SHOWN = 2;

const STAGE_COLOR: Partial<Record<OrderStatus, string>> = {
  received: 'bg-status-received',
  diagnostics: 'bg-status-diagnostics',
  in_service: 'bg-status-in-service',
  timing_test: 'bg-status-timing-test',
  ready: 'bg-status-ready',
};

function reason(kind: AttentionKind, order: OrderView): string {
  switch (kind) {
    case 'overdue':
      return `Overdue since ${formatUtcDateTime(order.endsAt)}`;
    case 'waiting_client':
      return 'Waiting for the client';
    case 'drop_off_today':
      return `Drop-off today, ${formatUtcDateTime(order.startsAt).split(', ')[1]}`;
    case 'to_collect':
      return order.handoffMode === 'studio' ? 'Ready to collect' : 'Ready to send';
  }
}

export function WorkshopOverviewPage() {
  const { catalog, kpi, orders, loading, error } = useData();
  const [searchParams, setSearchParams] = useSearchParams();
  const [now, setNow] = useState(() => Date.now());
  const [halfYear, setHalfYear] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const today = formatUtcDateKey(new Date(now));
  const week = useMemo(
    () => buildBenchSchedule(catalog, orders, today, 7),
    [catalog, orders, today],
  );

  if (error) {
    return (
      <Panel className="border-status-cancelled/40 p-6">
        <p className="text-sm text-status-cancelled">{error}</p>
      </Panel>
    );
  }
  if (loading || !kpi) {
    return <div className="py-12 text-sm text-muted">Loading overview…</div>;
  }

  const openOrder = (id: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (id === null) next.delete('order');
    else next.set('order', id);
    setSearchParams(next);
  };
  const selected = orders.find((o) => o.id === searchParams.get('order')) ?? null;

  const weeks = weeklyRevenue(orders, now, HALF_YEAR_WEEKS);
  const revenue = halfYear ? weeks.reduce((sum, w) => sum + w.revenue, 0) : kpi.revenue30d;
  const deliveredCount = halfYear
    ? weeks.reduce((sum, w) => sum + w.count, 0)
    : kpi.deliveredCount30d;
  const averageTicket = !halfYear
    ? kpi.averageTicket30d
    : deliveredCount > 0
      ? Math.round(revenue / deliveredCount)
      : 0;
  const attention = attentionList(orders, now);
  const arriving = nextDropOffs(orders, now).slice(0, ARRIVING_SHOWN);
  const stages = stageSummary(orders);
  const inProgress = stages.reduce((sum, s) => sum + s.value, 0);
  const results = timingResults(orders).slice(0, RESULTS_SHOWN);
  const dayMinutes =
    (catalog.studioHours.closeHourUtc - catalog.studioHours.openHourUtc) * 60;
  const title = 'text-sm font-medium text-muted';
  const figure = 'mt-1 font-mono text-3xl font-medium text-text tabular-nums';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold text-text">
          Workshop Overview
        </h1>
        <Button
          size="sm"
          onClick={() =>
            triggerCsvDownload('calibre-studio-all-orders.csv', buildOrdersCsv(orders))
          }
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Export CSV
        </Button>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel className="min-w-0 p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className={title}>
              Revenue, last {halfYear ? '6 months' : '30 days'}
            </h2>
            <div role="group" aria-label="Revenue period" className="flex gap-4 text-xs">
              {[false, true].map((option) => (
                <button
                  key={String(option)}
                  type="button"
                  aria-pressed={halfYear === option}
                  onClick={() => setHalfYear(option)}
                  className={`cursor-pointer py-2.5 underline-offset-4 lg:py-1 ${
                    halfYear === option
                      ? 'text-brass underline'
                      : 'text-muted hover:text-text'
                  }`}
                >
                  {option ? '6 months' : '30 days'}
                </button>
              ))}
            </div>
          </div>
          <div className={`${figure} text-4xl! text-brass!`}>
            <RollingMoney value={revenue} />
          </div>
          <p className="mt-1 text-xs text-muted">
            {deliveredCount} {deliveredCount === 1 ? 'watch' : 'watches'} delivered,{' '}
            {formatCurrency(averageTicket)} average ticket
          </p>
          <div className="mt-4">
            {halfYear ? (
              <WeeklyRevenue weeks={weeks} />
            ) : (
              <RevenueChart points={runningRevenue(kpi)} />
            )}
          </div>
        </Panel>

        <Panel className="min-w-0 p-5">
          <h2 className={title}>Needs attention</h2>
          {attention.length === 0 ? (
            <p className="mt-4 text-sm text-text">Nothing right now.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line">
              {attention.slice(0, ATTENTION_SHOWN).map(({ order, kinds }) => (
                <li key={order.id}>
                  <button
                    type="button"
                    onClick={() => openOrder(order.id)}
                    className="group w-full cursor-pointer py-3 text-left"
                  >
                    <span className="block truncate text-sm text-text group-hover:text-brass">
                      {order.watch.brand} {order.watch.model}
                    </span>
                    {kinds.map((kind) => (
                      <span
                        key={kind}
                        className={`mt-0.5 block text-xs ${
                          kind === 'overdue' ? 'text-status-cancelled' : 'text-muted'
                        }`}
                      >
                        {reason(kind, order)}
                      </span>
                    ))}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {attention.length > ATTENTION_SHOWN && (
            <p className="pt-2 text-xs text-muted">
              And {attention.length - ATTENTION_SHOWN} more on the board
            </p>
          )}
          {arriving.length > 0 && (
            <>
              <h2 className={`${title} mt-5`}>Next drop-offs</h2>
              <ul className="mt-2 divide-y divide-line">
                {arriving.map((order) => (
                  <li key={order.id}>
                    <button
                      type="button"
                      onClick={() => openOrder(order.id)}
                      className="group w-full cursor-pointer py-3 text-left"
                    >
                      <span className="block truncate text-sm text-text group-hover:text-brass">
                        {order.watch.brand} {order.watch.model}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted">
                        {formatUtcDateTime(order.startsAt)}, {order.watchmaker.name}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Panel>

        <Panel className="min-w-0 p-5 lg:col-span-2">
          <h2 className={title}>Watchmaker load, next 7 days</h2>
          <div className={figure}>{formatPercent(kpi.watchmakerLoad7dPct)}</div>
          <p className="mt-1 text-xs text-muted">
            {formatDuration(kpi.bookedMinutes7d)} booked of{' '}
            {formatDuration(kpi.availableMinutes7d)}
          </p>
          <div className="mt-4">
            <WeekLoad schedule={week} dayMinutes={dayMinutes} />
          </div>
        </Panel>

        <Panel className="min-w-0 p-5">
          <h2 className={title}>Active orders</h2>
          <div className={figure}>{kpi.activeOrdersCount}</div>
          <p className="mt-1 text-xs text-muted">
            {formatCurrency(inProgress)} of work in progress
          </p>
          {kpi.activeOrdersCount > 0 && (
            <div className="mt-5 flex h-2 gap-0.5" aria-hidden="true">
              {stages
                .filter((s) => s.count > 0)
                .map((s) => (
                  <span
                    key={s.status}
                    className={`rounded-[2px] ${STAGE_COLOR[s.status]}`}
                    style={{ flexGrow: s.count }}
                  />
                ))}
            </div>
          )}
          <dl className="mt-4 space-y-2.5 text-sm">
            {stages.map((s) => (
              <div key={s.status} className="flex items-center gap-2.5">
                <span
                  className={`h-2 w-2 rounded-full ${STAGE_COLOR[s.status]}`}
                  aria-hidden="true"
                />
                <dt className="text-text">{ORDER_STATUS_LABELS[s.status]}</dt>
                <dd className="ml-auto flex gap-4 font-mono text-xs tabular-nums">
                  <span className="text-text">{s.count}</span>
                  <span className="w-14 text-right text-muted">
                    {formatCurrency(s.value)}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </Panel>

        {results.length > 0 && (
          <Panel className="min-w-0 p-5 lg:col-span-3">
            <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
              <div>
                <h2 className={title}>Accuracy after service</h2>
                <div className={figure}>
                  ±{meanDeviation(results.map((r) => r.after)).toFixed(1)} s/day
                </div>
                <p className="mt-1 text-xs text-muted">
                  On average, down from ±
                  {meanDeviation(results.map((r) => r.before)).toFixed(1)} s/day.
                  {results.length > 1 && ` Last ${results.length} watches measured.`}
                </p>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
                <span className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full border-2 border-muted" />
                  Before
                </span>
                <span className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-brass" />
                  After
                </span>
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 bg-status-ready/20" />
                  Target {RATE_TARGET.min} to +{RATE_TARGET.max}
                </span>
              </div>
            </div>
            <div className="mt-5">
              <AccuracyResults results={results} onOpen={openOrder} />
            </div>
          </Panel>
        )}
      </div>

      <OrderDrawer order={selected} onClose={() => openOrder(null)} />
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import {
  buildBenchSchedule,
  parseDateKey,
  shiftDateKey,
  type BenchBlock,
  type BenchRow,
} from '../domain/benchSchedule.ts';
import {
  ORDER_STATUS_LABELS,
  formatDuration,
  formatUtcTime,
} from '../domain/format.ts';
import { formatUtcDateKey } from '../domain/schedule.ts';
import type { OrderStatus } from '../domain/types.ts';
import { OrderDrawer } from '../components/workshop/OrderDrawer.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Panel } from '../components/ui/Panel.tsx';

type View = 'day' | 'week';

const STATUS_DOT: Record<OrderStatus, string> = {
  received: 'bg-status-received',
  diagnostics: 'bg-status-diagnostics',
  in_service: 'bg-status-in-service',
  timing_test: 'bg-status-timing-test',
  ready: 'bg-status-ready',
  delivered: 'bg-status-delivered',
  cancelled: 'bg-status-cancelled',
};

const dayLabel = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

function formatDay(dateKey: string): string {
  return dayLabel.format(new Date(`${dateKey}T00:00:00.000Z`));
}

function clock(iso: string): string {
  return formatUtcTime(iso).replace(' UTC', '');
}

function blockHours(block: BenchBlock): string {
  return `${clock(block.startsAt)}–${clock(block.endsAt)}`;
}

function continuation(block: BenchBlock): string | null {
  if (block.continuesFromPreviousDay && block.continuesNextDay) {
    return 'All day, continues';
  }
  if (block.continuesNextDay) return 'Continues next day';
  if (block.continuesFromPreviousDay) return 'From the day before';
  return null;
}

function StatusLine({ status }: { status: OrderStatus }) {
  return (
    <span className="flex items-center gap-1.5 text-[11px] text-muted">
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[status]}`}
        aria-hidden="true"
      />
      <span className="truncate">{ORDER_STATUS_LABELS[status]}</span>
    </span>
  );
}

const BLOCK_CLASS =
  'min-w-0 overflow-hidden rounded-[6px] border border-line bg-raised text-left transition-colors hover:border-brass/60 cursor-pointer';

function BlockButton({
  block,
  onOpen,
  className = '',
  style,
}: {
  block: BenchBlock;
  onOpen: (id: string) => void;
  className?: string;
  style?: React.CSSProperties;
}) {
  const { order } = block;
  const note = continuation(block);
  const watch = `${order.watch.brand} ${order.watch.model}`;
  return (
    <button
      type="button"
      onClick={() => onOpen(order.id)}
      title={`${order.number}, ${watch}, ${blockHours(block)} UTC`}
      className={`${BLOCK_CLASS} flex flex-col gap-0.5 px-2.5 py-2 ${className}`}
      style={style}
    >
      <span className="font-mono text-[11px] text-text tabular-nums">
        {blockHours(block)}
      </span>
      <span className="line-clamp-3 text-xs font-medium text-text">{watch}</span>
      <span className="truncate font-mono text-[11px] text-muted">
        {order.number}
      </span>
      <StatusLine status={order.status} />
      {note && <span className="truncate text-[11px] text-muted">{note}</span>}
    </button>
  );
}

function RowHeader({ row }: { row: BenchRow }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-sm font-medium text-text">
        {row.watchmaker.name}
      </div>
      <div className="mt-0.5 text-xs text-muted">
        {row.bookedMinutes === 0
          ? 'Free'
          : `${formatDuration(row.bookedMinutes)} booked, ${row.loadPct}%`}
      </div>
    </div>
  );
}

function DayTimeline({
  rows,
  openHour,
  closeHour,
  nowAt,
  onOpen,
}: {
  rows: BenchRow[];
  openHour: number;
  closeHour: number;
  /** Position of the current time inside the studio day, null outside it */
  nowAt: number | null;
  onOpen: (id: string) => void;
}) {
  const hours = Array.from(
    { length: closeHour - openHour + 1 },
    (_, i) => openHour + i,
  );
  const at = (hour: number) =>
    `${((hour - openHour) / (closeHour - openHour)) * 100}%`;

  return (
    <Panel className="hidden p-5 lg:block">
      <div className="grid grid-cols-[11rem_1fr] gap-x-5">
        <div />
        <div className="relative h-6 font-mono text-[11px] text-muted">
          {hours.map((hour) => (
            <span
              key={hour}
              className="absolute -translate-x-1/2 tabular-nums"
              style={{ left: at(hour) }}
            >
              {hour}:00
            </span>
          ))}
        </div>
        {rows.map((row) => (
          <div key={row.watchmaker.id} className="contents">
            <div className="flex items-center border-t border-line">
              <RowHeader row={row} />
            </div>
            <div className="relative h-28 border-t border-line">
              {hours.map((hour) => (
                <span
                  key={hour}
                  aria-hidden="true"
                  className="absolute inset-y-0 w-px bg-line/60"
                  style={{ left: at(hour) }}
                />
              ))}
              {row.days[0].blocks.map((block) => (
                <BlockButton
                  key={block.order.id}
                  block={block}
                  onOpen={onOpen}
                  className="absolute inset-y-1.5"
                  style={{
                    left: `${block.from * 100}%`,
                    width: `${(block.to - block.from) * 100}%`,
                  }}
                />
              ))}
              {nowAt !== null && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 w-0.5 bg-brass"
                  style={{ left: `${nowAt * 100}%` }}
                />
              )}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function WeekGrid({
  rows,
  dateKeys,
  todayKey,
  onOpen,
  onDay,
}: {
  rows: BenchRow[];
  dateKeys: string[];
  todayKey: string;
  onOpen: (id: string) => void;
  onDay: (dateKey: string) => void;
}) {
  return (
    <Panel className="hidden p-5 lg:block">
      <table className="w-full table-fixed border-collapse">
        <caption className="sr-only">Watchmaker bookings by day</caption>
        <thead>
          <tr>
            <th scope="col" className="w-36">
              <span className="sr-only">Watchmaker</span>
            </th>
            {dateKeys.map((key) => (
              <th
                key={key}
                scope="col"
                className="px-1 pb-3 text-left text-xs font-medium"
              >
                <button
                  type="button"
                  onClick={() => onDay(key)}
                  aria-label={`Open ${formatDay(key)}`}
                  className={`cursor-pointer underline-offset-4 hover:underline ${
                    key === todayKey ? 'text-brass' : 'text-muted'
                  }`}
                >
                  {formatDay(key)}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.watchmaker.id} className="border-t border-line align-top">
              <th scope="row" className="py-3 pr-3 text-left font-normal">
                <RowHeader row={row} />
              </th>
              {row.days.map((day) => (
                <td key={day.dateKey} className="h-20 px-1 py-2">
                  <div className="space-y-1.5">
                    {day.blocks.map((block) => (
                      <BlockButton
                        key={block.order.id}
                        block={block}
                        onOpen={onOpen}
                        className="w-full"
                      />
                    ))}
                  </div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

/** Below the lg breakpoint both views are a plain list per watchmaker. */
function Agenda({
  rows,
  view,
  onOpen,
}: {
  rows: BenchRow[];
  view: View;
  onOpen: (id: string) => void;
}) {
  return (
    <div className="space-y-4 lg:hidden">
      {rows.map((row) => (
        <Panel key={row.watchmaker.id} className="space-y-3 p-4">
          <RowHeader row={row} />
          {row.days
            .filter((day) => day.blocks.length > 0)
            .map((day) => (
              <div key={day.dateKey} className="space-y-1.5">
                {view === 'week' && (
                  <div className="text-xs text-muted">{formatDay(day.dateKey)}</div>
                )}
                {day.blocks.map((block) => (
                  <BlockButton
                    key={block.order.id}
                    block={block}
                    onOpen={onOpen}
                    className="w-full"
                  />
                ))}
              </div>
            ))}
        </Panel>
      ))}
    </div>
  );
}

export function WorkshopSchedulePage() {
  const { catalog, orders, loading, error } = useData();
  const [searchParams, setSearchParams] = useSearchParams();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const view: View = searchParams.get('view') === 'week' ? 'week' : 'day';
  const todayKey = formatUtcDateKey(new Date(now));
  const dateParam = searchParams.get('date');
  const dateKey = parseDateKey(dateParam) === null ? todayKey : dateParam!;
  const step = view === 'week' ? 7 : 1;
  const { openHourUtc, closeHourUtc } = catalog.studioHours;

  const schedule = useMemo(
    () => buildBenchSchedule(catalog, orders, dateKey, step),
    [catalog, orders, dateKey, step],
  );

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setSearchParams(next);
  };
  const goTo = (key: string) => update({ date: key === todayKey ? null : key });
  const openOrder = (id: string) => update({ order: id });

  if (loading) {
    return <div className="py-12 text-sm text-muted">Loading schedule…</div>;
  }
  if (error) {
    return (
      <Panel className="border-status-cancelled/40 p-6">
        <p className="text-sm text-status-cancelled">{error}</p>
      </Panel>
    );
  }

  const selected =
    orders.find((o) => o.id === searchParams.get('order')) ?? null;
  const nowPosition =
    (now - Date.parse(`${todayKey}T00:00:00.000Z`) - openHourUtc * 3_600_000) /
    ((closeHourUtc - openHourUtc) * 3_600_000);
  const nowAt =
    dateKey === todayKey && nowPosition >= 0 && nowPosition <= 1
      ? nowPosition
      : null;
  const lastKey = schedule.dateKeys[schedule.dateKeys.length - 1];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-semibold text-text">
            Bench Schedule
          </h1>
          <p className="mt-0.5 text-xs text-muted" aria-live="polite">
            {view === 'day'
              ? formatDay(dateKey)
              : `${formatDay(dateKey)} to ${formatDay(lastKey)}`}
            , studio hours {openHourUtc}:00–{closeHourUtc}:00 UTC
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Schedule range" className="flex gap-1">
            {(['day', 'week'] as const).map((option) => (
              <Button
                key={option}
                size="sm"
                variant={view === option ? 'primary' : 'secondary'}
                aria-pressed={view === option}
                onClick={() => update({ view: option === 'week' ? 'week' : null })}
              >
                {option === 'day' ? 'Day' : 'Week'}
              </Button>
            ))}
          </div>
          <div className="flex gap-1">
            <Button
              size="sm"
              aria-label={view === 'week' ? 'Previous 7 days' : 'Previous day'}
              onClick={() => goTo(shiftDateKey(dateKey, -step))}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              disabled={dateKey === todayKey}
              onClick={() => goTo(todayKey)}
            >
              Today
            </Button>
            <Button
              size="sm"
              aria-label={view === 'week' ? 'Next 7 days' : 'Next day'}
              onClick={() => goTo(shiftDateKey(dateKey, step))}
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>

      {view === 'day' ? (
        <DayTimeline
          rows={schedule.rows}
          openHour={openHourUtc}
          closeHour={closeHourUtc}
          nowAt={nowAt}
          onOpen={openOrder}
        />
      ) : (
        <WeekGrid
          rows={schedule.rows}
          dateKeys={schedule.dateKeys}
          todayKey={todayKey}
          onOpen={openOrder}
          onDay={(key) =>
            update({ view: null, date: key === todayKey ? null : key })
          }
        />
      )}
      <Agenda rows={schedule.rows} view={view} onOpen={openOrder} />

      <OrderDrawer order={selected} onClose={() => update({ order: null })} />
    </div>
  );
}

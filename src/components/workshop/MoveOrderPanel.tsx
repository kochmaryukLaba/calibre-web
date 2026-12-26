import { useEffect, useRef, useState } from 'react';
import { useData } from '../../data/DataContext.tsx';
import { listRescheduleSlots } from '../../domain/clientChanges.ts';
import { formatUtcDate, formatUtcDateTime, formatUtcTime } from '../../domain/format.ts';
import { formatUtcDateKey } from '../../domain/schedule.ts';
import type { OrderView } from '../../domain/types.ts';
import { Button } from '../ui/Button.tsx';

const DAYS_SHOWN = 5;

/** Gives an order that has not been started another time or watchmaker. */
export function MoveOrderPanel({
  order,
  onMoved,
}: {
  order: OrderView;
  onMoved: () => void;
}) {
  const { source, catalog, snapshot } = useData();
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  const [watchmakerId, setWatchmakerId] = useState(order.watchmakerId);
  const [dateUtc, setDateUtc] = useState(
    order.startsAt.slice(0, 10) < today ? today : order.startsAt.slice(0, 10),
  );
  const [startsAt, setStartsAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstRef = useRef<HTMLSelectElement>(null);

  useEffect(() => firstRef.current?.focus(), []);

  const days = Array.from({ length: DAYS_SHOWN }, (_, i) =>
    formatUtcDateKey(new Date(Date.parse(nowIso) + i * 86_400_000)),
  );
  const slots = listRescheduleSlots(
    catalog,
    order,
    order.totalMinutes,
    snapshot?.bookings ?? [],
    dateUtc,
    nowIso,
    watchmakerId,
  );
  const selected = slots.find((s) => s.startsAt === startsAt);
  const watchmaker = catalog.watchmakers.find((w) => w.id === watchmakerId);

  const pickDate = (date: string) => {
    setDateUtc(date);
    setStartsAt(null);
    setError(null);
  };

  const move = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      await source.moveOrder(order.id, selected.startsAt, watchmakerId);
      onMoved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The order could not be moved.');
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Move order"
      className="space-y-4 rounded-[10px] border border-white/[0.06] bg-bg/60 p-4"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1.5 text-xs text-muted">
          <span>Watchmaker</span>
          <select
            ref={firstRef}
            value={watchmakerId}
            onChange={(e) => {
              // The chosen hour stays chosen when the new watchmaker is free then too
              setWatchmakerId(e.target.value);
              setError(null);
            }}
            className="w-full rounded-[6px] border border-line bg-raised px-3 py-2 text-sm text-text"
          >
            {catalog.watchmakers.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1.5 text-xs text-muted">
          <span>Date (UTC)</span>
          <input
            type="date"
            value={dateUtc}
            min={today}
            onChange={(e) => e.target.value && pickDate(e.target.value)}
            className="w-full rounded-[6px] border border-line bg-raised px-3 py-2 font-mono text-sm text-text"
          />
        </label>
      </div>

      <div className="flex flex-wrap gap-x-4 text-xs">
        {days.map((day) => (
          <button
            key={day}
            type="button"
            aria-pressed={day === dateUtc}
            onClick={() => pickDate(day)}
            className={`cursor-pointer py-2.5 underline-offset-4 lg:py-1 ${
              day === dateUtc ? 'text-brass underline' : 'text-muted hover:text-text'
            }`}
          >
            {day === today
              ? 'Today'
              : formatUtcDate(`${day}T12:00:00.000Z`).split(',')[0]}
          </button>
        ))}
      </div>

      {slots.length === 0 ? (
        <p className="text-sm text-muted">
          {watchmaker?.name} has no free time on this day.
        </p>
      ) : (
        <div role="group" aria-label="Free times" className="grid grid-cols-4 gap-2">
          {slots.map((slot) => (
            <button
              key={slot.startsAt}
              type="button"
              aria-pressed={slot.startsAt === startsAt}
              onClick={() => setStartsAt(slot.startsAt)}
              className={`cursor-pointer rounded-[6px] border py-2.5 font-mono text-sm tabular-nums transition-colors lg:py-2 ${
                slot.startsAt === startsAt
                  ? 'border-brass bg-brass-soft text-text'
                  : 'border-line bg-surface text-text hover:border-brass/50'
              }`}
            >
              {formatUtcTime(slot.startsAt).replace(' UTC', '')}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted" aria-live="polite">
          {selected
            ? `Ready by ${formatUtcDateTime(selected.endsAt)}`
            : 'Choose a time. The price stays the same.'}
        </p>
        <Button
          size="sm"
          variant="primary"
          disabled={!selected || busy}
          onClick={() => void move()}
        >
          Move order
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-status-cancelled">
          {error}
        </p>
      )}
    </section>
  );
}

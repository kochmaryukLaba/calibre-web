import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Check } from 'lucide-react';
import { useData } from '../../data/DataContext.tsx';
import { rebookPath } from '../../domain/rebook.ts';
import { canClientChange, listRescheduleSlots } from '../../domain/clientChanges.ts';
import {
  formatUtcDate,
  formatUtcDateTime,
  formatUtcTime,
} from '../../domain/format.ts';
import { formatUtcDateKey } from '../../domain/schedule.ts';
import type { OrderView } from '../../domain/types.ts';
import { Button } from '../ui/Button.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';

const DAYS_SHOWN = 7;

interface BookingChangeProps {
  order: OrderView;
  /** Keeps this order on screen once it drops out of the active list */
  onBeforeCancel: () => void;
}

/** Lets the client move or cancel a booking. Render with key={order.id}. */
export function BookingChange({ order, onBeforeCancel }: BookingChangeProps) {
  const { source, catalog, snapshot } = useData();
  const [picking, setPicking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [dateUtc, setDateUtc] = useState(order.startsAt.slice(0, 10));
  const [startsAt, setStartsAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<'moved' | 'cancelled' | null>(null);
  const resultRef = useRef<HTMLParagraphElement>(null);
  const cancelRef = useRef<HTMLSpanElement>(null);

  // The pressed button is gone by now, so hand the focus to the outcome
  useEffect(() => {
    if (done) resultRef.current?.focus({ preventScroll: true });
  }, [done]);

  const nowIso = new Date().toISOString();
  const changeable = canClientChange(order, nowIso);
  if (!changeable && !done) return null;

  const days = Array.from({ length: DAYS_SHOWN }, (_, i) =>
    formatUtcDateKey(new Date(Date.parse(nowIso) + i * 86_400_000)),
  );
  const slots = picking
    ? listRescheduleSlots(
        catalog,
        order,
        order.totalMinutes,
        snapshot?.bookings ?? [],
        dateUtc,
        nowIso,
      )
    : [];
  const selected = slots.find((s) => s.startsAt === startsAt);

  const pickDate = (date: string) => {
    setDateUtc(date);
    setStartsAt(null);
    setError(null);
  };

  const run = async (
    action: () => Promise<unknown>,
    outcome: 'moved' | 'cancelled',
  ) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await action();
      setPicking(false);
      setStartsAt(null);
      setDone(outcome);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Your booking could not be changed.',
      );
    } finally {
      setBusy(false);
    }
  };

  const closeDialog = () => {
    setConfirming(false);
    cancelRef.current?.querySelector('button')?.focus();
  };

  return (
    <section
      aria-label="Change your booking"
      className="space-y-4 border-t border-line pt-4"
    >
      {done && (
        <p
          ref={resultRef}
          tabIndex={-1}
          role="status"
          className="flex items-start gap-2 text-sm text-text outline-none"
        >
          <Check
            className="mt-0.5 h-4 w-4 shrink-0 text-status-ready"
            aria-hidden="true"
          />
          {done === 'moved' ? (
            <span>
              Booking moved to {formatUtcDateTime(order.startsAt)}. Your watch
              will be ready {formatUtcDateTime(order.endsAt)}.
            </span>
          ) : (
            <span>
              Booking cancelled.{' '}
              <Link
                to={rebookPath(order)}
                className="text-brass underline underline-offset-4"
              >
                Book a new visit
              </Link>
            </span>
          )}
        </p>
      )}

      {changeable && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted">
            You can move or cancel this booking until{' '}
            {formatUtcDateTime(order.startsAt)}.
          </p>
          <div className="flex gap-2">
            <Button
              className="flex-1 whitespace-nowrap px-3 sm:flex-none sm:px-4"
              aria-expanded={picking}
              disabled={busy}
              onClick={() => {
                setPicking(!picking);
                pickDate(order.startsAt.slice(0, 10));
                setDone(null);
              }}
            >
              {picking ? 'Keep current time' : 'Reschedule'}
            </Button>
            <span ref={cancelRef} className="flex flex-1 sm:flex-none">
              <Button
                variant="danger"
                className="w-full whitespace-nowrap px-3 sm:px-4"
                disabled={busy}
                onClick={() => setConfirming(true)}
              >
                Cancel booking
              </Button>
            </span>
          </div>
        </div>
      )}

      {changeable && picking && (
        <div className="space-y-4 rounded-[8px] border border-line bg-bg/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-text">
              New time with {order.watchmaker.name}
            </h3>
            <input
              type="date"
              aria-label="New date (UTC)"
              value={dateUtc}
              min={days[0]}
              onChange={(e) => e.target.value && pickDate(e.target.value)}
              className="rounded-[6px] border border-line bg-raised px-2.5 py-1.5 font-mono text-xs text-text"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {days.map((day) => (
              <button
                key={day}
                type="button"
                aria-pressed={day === dateUtc}
                onClick={() => pickDate(day)}
                className={`shrink-0 cursor-pointer rounded-[6px] border px-3 py-2 font-mono text-xs transition-colors ${
                  day === dateUtc
                    ? 'border-brass bg-brass font-medium text-bg'
                    : 'border-line bg-surface text-muted hover:border-brass/50 hover:text-text'
                }`}
              >
                {/* A week never needs the year */}
                {formatUtcDate(`${day}T12:00:00.000Z`).split(',')[0]}
              </button>
            ))}
          </div>

          {slots.length === 0 ? (
            <p className="py-3 text-sm text-muted">
              {order.watchmaker.name} has no free time on this day. Try another
              date.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {slots.map((slot) => (
                <button
                  key={slot.startsAt}
                  type="button"
                  aria-pressed={slot.startsAt === startsAt}
                  onClick={() => setStartsAt(slot.startsAt)}
                  className={`cursor-pointer rounded-[6px] border px-3 py-2.5 text-left font-mono text-sm tabular-nums transition-colors ${
                    slot.startsAt === startsAt
                      ? 'border-brass bg-brass-soft text-text'
                      : 'border-line bg-surface text-text hover:border-brass/50'
                  }`}
                >
                  {formatUtcTime(slot.startsAt)}
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted">
              {selected
                ? `Ready ${formatUtcDateTime(selected.endsAt)}. The price stays the same.`
                : 'Choose a time. The price stays the same.'}
            </p>
            <Button
              variant="primary"
              disabled={!selected || busy}
              onClick={() =>
                selected &&
                void run(
                  () => source.rescheduleBooking(order.id, selected.startsAt),
                  'moved',
                )
              }
            >
              {selected
                ? `Move to ${formatUtcDateTime(selected.startsAt)}`
                : 'Move booking'}
            </Button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs text-status-cancelled">
          {error}
        </p>
      )}

      <ConfirmDialog
        open={confirming}
        title="Cancel this booking?"
        description={`${order.watch.brand} ${order.watch.model}, ${formatUtcDateTime(order.startsAt)}. The time will be released, and this cannot be undone.`}
        confirmLabel="Cancel booking"
        cancelLabel="Keep booking"
        onCancel={closeDialog}
        onConfirm={() => {
          setConfirming(false);
          onBeforeCancel();
          void run(() => source.cancelBooking(order.id), 'cancelled');
        }}
      />
    </section>
  );
}

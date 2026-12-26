import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useData } from '../../data/DataContext.tsx';
import { formatUtcDate } from '../../domain/format.ts';
import {
  SERIAL_MAX_INPUT,
  findWatchHistories,
  visitDate,
} from '../../domain/watchHistory.ts';
import type { OrderView } from '../../domain/types.ts';
import { Button } from '../ui/Button.tsx';

/** Serial number of the watch and its other visits. Render with key={order.id}. */
export function WatchSerialSection({ order }: { order: OrderView }) {
  const { source, orders } = useData();
  const [serial, setSerial] = useState(order.watch.serial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const history = findWatchHistories(
    orders,
    order.watch.serial,
    new Date().toISOString(),
  ).find((h) => h.visits.some((v) => v.id === order.id));
  const others = history?.visits.filter((v) => v.id !== order.id) ?? [];

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await source.setWatchSerial(order.id, serial);
      setSerial(serial.trim());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save the serial number.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Serial number and service history"
      className="space-y-3 rounded-[10px] border border-white/[0.06] bg-bg/60 p-4 text-xs"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="flex items-end gap-2">
        <label className="min-w-0 flex-1 space-y-1.5">
          <span className="block text-muted">Serial number</span>
          <input
            type="text"
            value={serial}
            maxLength={SERIAL_MAX_INPUT}
            autoComplete="off"
            onChange={(e) => setSerial(e.target.value)}
            placeholder="Not recorded"
            className="h-9 w-full rounded-[6px] border border-line bg-raised px-3 font-mono text-sm text-text placeholder:text-muted"
          />
        </label>
        <Button
          type="submit"
          className="h-9"
          disabled={busy || serial.trim() === order.watch.serial}
        >
          Save
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-status-cancelled">
          {error}
        </p>
      )}

      {order.watch.serial && (
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-muted">
              {others.length === 0
                ? 'No other visits on record'
                : others.length === 1
                  ? '1 other visit'
                  : `${others.length} other visits`}
            </span>
            {others.length > 0 && (
              <Link
                to={`/history?serial=${encodeURIComponent(order.watch.serial)}`}
                className="text-brass underline-offset-4 hover:underline"
              >
                Service history
              </Link>
            )}
          </div>
          {others.map((visit) => (
            <Link
              key={visit.id}
              to={`/workshop?order=${visit.id}`}
              className="flex justify-between gap-3 text-text underline-offset-4 hover:underline"
            >
              <span className="truncate">
                <span className="font-mono">{visit.number}</span>{' '}
                {visit.items[0]?.serviceName}
              </span>
              <span className="shrink-0 text-muted">
                {formatUtcDate(visitDate(visit))}
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

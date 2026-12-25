import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { CalendarClock, Plus } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import { formatUtcDateKey } from '../domain/schedule.ts';
import { calculatePackageQuote } from '../domain/price.ts';
import {
  formatCurrency,
  formatDuration,
  formatUtcDateTime,
  formatUtcTime,
} from '../domain/format.ts';
import type { TimeSlot } from '../domain/types.ts';
import { Panel } from '../components/ui/Panel.tsx';
import { Button } from '../components/ui/Button.tsx';

export function BookPage() {
  const { source, catalog, snapshot } = useData();
  const navigate = useNavigate();

  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);

  // Tomorrow UTC for slot preview
  const [tomorrowUtc] = useState(() =>
    formatUtcDateKey(new Date(Date.now() + 86_400_000)),
  );
  const sampleQuote = calculatePackageQuote(
    catalog,
    'full_overhaul',
    'chronograph',
  );

  useEffect(() => {
    let active = true;
    void source
      .getSlots({
        dateUtc: tomorrowUtc,
        durationMinutes: sampleQuote.totalMinutes,
        watchmakerId: 'any',
      })
      .then((next) => {
        if (active) setSlots(next);
      });
    return () => {
      active = false;
    };
  }, [source, tomorrowUtc, sampleQuote.totalMinutes, snapshot?.session.revision]);

  const handleQuickDemoBooking = async () => {
    if (slots.length === 0) return;
    setSubmitting(true);
    setBookingError(null);
    try {
      const firstSlot = slots[0];
      const created = await source.createBooking({
        watchClass: 'chronograph',
        items: catalog.packages[1].items,
        watchmakerId: firstSlot.watchmakerId,
        startsAt: firstSlot.startsAt,
        handoffMode: 'studio',
        clientName: 'Oliver Sterling',
        clientPhone: '+1 (415) 555-0190',
        watchBrand: 'Omega',
        watchModel: 'Speedmaster Calibre 321',
        watchReference: '311.30.40.30.01.001',
        notes: 'Created from Stage 1 LocalSource verification screen.',
      });
      navigate(`/book/confirmed/${created.id}`);
    } catch (err) {
      setBookingError(
        err instanceof Error ? err.message : 'Unable to create booking.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <span className="font-mono text-xs uppercase tracking-wider text-brass">
          Stage 2 Placeholder · Live Slot Engine
        </span>
        <h1 className="mt-1 font-display text-3xl font-semibold text-text">
          Book Mechanical Watch Service
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          The procedural 3D Exploded View and 3-step booking wizard will be built
          in Stage 2. Right now you can verify live UTC slot computation and
          cross-tab persistence through <code className="font-mono text-text">LocalSource</code>.
        </p>
      </div>

      <Panel className="p-5 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-medium text-text">
              <CalendarClock className="h-4 w-4 text-brass" aria-hidden="true" />
              Available UTC Slots for {tomorrowUtc}
            </div>
            <p className="mt-1 text-xs text-muted">
              Sample quote: Full Mechanical Overhaul · Chronograph ·{' '}
              <span className="font-mono text-text tabular-nums">
                {formatCurrency(sampleQuote.total)} ·{' '}
                {formatDuration(sampleQuote.totalMinutes)}
              </span>
            </p>
          </div>

          <Button
            variant="primary"
            size="sm"
            disabled={submitting || slots.length === 0}
            onClick={handleQuickDemoBooking}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {submitting ? 'Creating…' : 'Create Test Booking'}
          </Button>
        </div>

        {bookingError && (
          <p className="text-xs text-status-cancelled">{bookingError}</p>
        )}

        {slots.length === 0 ? (
          <p className="text-sm text-muted">No open slots for this date.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {slots.map((slot) => (
              <div
                key={slot.startsAt}
                className="rounded-[6px] border border-line bg-raised px-3 py-2.5 font-mono text-xs tabular-nums"
              >
                <div className="text-brass font-medium">
                  {formatUtcTime(slot.startsAt)}
                </div>
                <div className="mt-1 text-[11px] text-muted">
                  Ready: {formatUtcDateTime(slot.endsAt)}
                </div>
                <div className="mt-0.5 text-[11px] text-muted">
                  {slot.availableWatchmakerIds.length} watchmaker(s) free
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

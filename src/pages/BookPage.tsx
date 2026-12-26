import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Truck,
  Building2,
} from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import {
  calculateLineItem,
  calculatePackageQuote,
  calculateQuote,
} from '../domain/price.ts';
import { wantsContacts } from '../domain/rebook.ts';
import { SERIAL_MAX_INPUT } from '../domain/watchHistory.ts';
import { formatUtcDateKey } from '../domain/schedule.ts';
import {
  formatCurrency,
  formatDuration,
  formatUtcDate,
  formatUtcDateTime,
  formatUtcTime,
} from '../domain/format.ts';
import {
  DataSourceError,
  type HandoffMode,
  type OrderView,
  type ServiceSelection,
  type TimeSlot,
  type WatchClassId,
  type ZoneId,
} from '../domain/types.ts';
import { WatchViewer3D } from '../components/watch/WatchViewer3D.tsx';
import {
  WATCH_EDITIONS,
  getDefaultEditionForClass,
  type WatchEditionId,
} from '../components/watch/watchEditions.ts';
import { ClassTabs } from '../components/watch/ClassTabs.tsx';
import { Panel } from '../components/ui/Panel.tsx';
import { Button } from '../components/ui/Button.tsx';
import { RollingMoney } from '../components/ui/RollingMoney.tsx';

type BookingStep = 1 | 2 | 3;

const WATCH_PRESETS: Record<
  WatchClassId,
  { brand: string; model: string; reference: string }
> = {
  dress: {
    brand: 'Vaurelle',
    model: 'Slimline Thirty-Eight',
    reference: 'VS-3801',
  },
  diver: {
    brand: 'Corwick',
    model: 'Harbour 39',
    reference: 'CH-3901N',
  },
  chronograph: {
    brand: 'Aldermoor',
    model: 'Orbit Chronograph',
    reference: 'AO.4210.01',
  },
};

function selectionKey(sel: ServiceSelection): string {
  return `${sel.serviceId}::${sel.zoneId ?? 'watch'}`;
}

function getNextUtcDates(count: number): string[] {
  const base = Date.now();
  const dates: string[] = [];
  for (let i = 1; i <= count; i++) {
    dates.push(formatUtcDateKey(new Date(base + i * 86_400_000)));
  }
  return dates;
}

export function BookPage() {
  const { orders, loading } = useData();
  const { state } = useLocation();
  const [searchParams] = useSearchParams();
  const again = searchParams.get('again');

  // The form takes its starting values once, so the earlier order has to be there first
  if (again && loading) {
    return <div className="py-12 text-sm text-muted">Loading your watch…</div>;
  }
  return (
    <BookingForm
      key={again}
      previous={orders.find((o) => o.number === again)}
      withContacts={wantsContacts(state)}
    />
  );
}

function BookingForm({
  previous: found,
  withContacts,
}: {
  previous: OrderView | undefined;
  withContacts: boolean;
}) {
  const { source, catalog, snapshot } = useData();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Kept from the first render: the order may change while the form is being filled in
  const [previous] = useState(found);

  // Resolve initial class & package from query string if provided
  const initialClass: WatchClassId = (() => {
    if (previous) return previous.watch.watchClass;
    const param = searchParams.get('class');
    if (param === 'dress' || param === 'diver' || param === 'chronograph') {
      return param;
    }
    return 'chronograph';
  })();

  const initialSelections: ServiceSelection[] = (() => {
    const customParam = searchParams.get('services');
    if (customParam) {
      const parsed: ServiceSelection[] = [];
      const seen = new Set<string>();
      for (const token of customParam.split(',')) {
        const [sId, rawZone] = token.trim().split(':');
        const svc = catalog.services.find((s) => s.id === sId);
        if (!svc) continue;
        if (svc.scope === 'watch') {
          const key = `${svc.id}::watch`;
          if (!seen.has(key)) {
            seen.add(key);
            parsed.push({ serviceId: svc.id, zoneId: null });
          }
        } else {
          const zId = (
            rawZone && svc.zones.includes(rawZone as ZoneId)
              ? rawZone
              : svc.zones[0]
          ) as ZoneId | undefined;
          if (zId) {
            const key = `${svc.id}::${zId}`;
            if (!seen.has(key)) {
              seen.add(key);
              parsed.push({ serviceId: svc.id, zoneId: zId });
            }
          }
        }
      }
      if (parsed.length > 0) return parsed;
    }

    const pkgId = searchParams.get('package');
    if (pkgId) {
      const pkg = catalog.packages.find((p) => p.id === pkgId);
      if (pkg) return pkg.items.map((item) => ({ ...item }));
    }
    if (previous) {
      return previous.items.map(({ serviceId, zoneId }) => ({ serviceId, zoneId }));
    }
    return [{ serviceId: 'overhaul', zoneId: 'movement' }];
  })();

  const initialWatch = previous?.watch ?? WATCH_PRESETS[initialClass];

  const [step, setStep] = useState<BookingStep>(1);

  const goToStep = (next: BookingStep) => {
    setStep(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Step 1 state
  const [watchClass, setWatchClass] = useState<WatchClassId>(initialClass);
  const [editionId, setEditionId] = useState<WatchEditionId>(() => {
    const param = searchParams.get('edition') as WatchEditionId | null;
    if (
      param &&
      WATCH_EDITIONS.some(
        (e) => e.id === param && e.watchClass === initialClass,
      )
    ) {
      return param;
    }
    return getDefaultEditionForClass(initialClass).id;
  });
  const [selections, setSelections] =
    useState<ServiceSelection[]>(initialSelections);
  const [exploded, setExploded] = useState(false);
  const [focusedZone, setFocusedZone] = useState<ZoneId | null>(null);
  const [breakdownOpen, setBreakdownOpen] = useState(false);

  // Step 2 state
  const [dateChoices] = useState<string[]>(() => getNextUtcDates(7));
  const [dateUtc, setDateUtc] = useState<string>(() => getNextUtcDates(1)[0]);
  const [watchmakerId, setWatchmakerId] = useState<string>('any');
  const [handoffMode, setHandoffMode] = useState<HandoffMode>(
    previous?.handoffMode ?? 'studio',
  );
  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<TimeSlot | null>(null);

  // Step 3 state (pre-filled fictional international demo data).
  // The owner of a watch booked again is known to the workshop only.
  const owner = previous
    ? withContacts
      ? previous.client
      : { name: '', phone: '' }
    : { name: 'Oliver Sterling', phone: '+1 (415) 555-0190' };
  const [clientName, setClientName] = useState(owner.name);
  const [clientPhone, setClientPhone] = useState(owner.phone);
  const [watchBrand, setWatchBrand] = useState(initialWatch.brand);
  const [watchModel, setWatchModel] = useState(initialWatch.model);
  const [watchSerial, setWatchSerial] = useState(previous?.watch.serial ?? '');
  const [watchReference, setWatchReference] = useState(initialWatch.reference);
  const [notes, setNotes] = useState('');
  const [watchDetailsEdited, setWatchDetailsEdited] = useState(
    previous !== undefined,
  );

  // Submission & error state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [slotTakenError, setSlotTakenError] = useState(false);

  // Live quote calculation
  const quote = useMemo(
    () => calculateQuote(catalog, watchClass, selections, 0),
    [catalog, watchClass, selections],
  );

  // Zones highlighted in 3D/2D = zones that have at least one selected service
  const selectedZones = useMemo<ZoneId[]>(() => {
    const set = new Set<ZoneId>();
    for (const s of selections) {
      if (s.zoneId) set.add(s.zoneId);
    }
    return Array.from(set);
  }, [selections]);

  const selectionKeys = useMemo(
    () => new Set(selections.map(selectionKey)),
    [selections],
  );

  const activePackageId = useMemo(() => {
    for (const pkg of catalog.packages) {
      if (pkg.items.length !== selections.length) continue;
      const allMatch = pkg.items.every((item) =>
        selectionKeys.has(selectionKey(item)),
      );
      if (allMatch) return pkg.id;
    }
    return null;
  }, [catalog.packages, selections.length, selectionKeys]);

  const handleClassChange = (nextClass: WatchClassId) => {
    setWatchClass(nextClass);
    setEditionId(getDefaultEditionForClass(nextClass).id);
    setSelectedSlot(null);
    if (!watchDetailsEdited) {
      setWatchBrand(WATCH_PRESETS[nextClass].brand);
      setWatchModel(WATCH_PRESETS[nextClass].model);
      setWatchReference(WATCH_PRESETS[nextClass].reference);
    }
  };

  const toggleService = (serviceId: string, zoneId: ZoneId | null) => {
    const targetKey = selectionKey({ serviceId, zoneId });
    setSelections((prev) => {
      const exists = prev.some((s) => selectionKey(s) === targetKey);
      if (exists) {
        return prev.filter((s) => selectionKey(s) !== targetKey);
      }
      return [...prev, { serviceId, zoneId }];
    });
    if (zoneId) setFocusedZone(zoneId);
    setSelectedSlot(null);
  };

  // Clicking a 3D or 2D watch zone toggles its primary service or focuses it
  const handleToggleZoneFromModel = (zoneId: ZoneId) => {
    setFocusedZone(zoneId);
    const zoneServices = catalog.services.filter(
      (s) => s.scope === 'zone' && s.zones.includes(zoneId),
    );
    if (zoneServices.length === 0) return;

    const alreadySelectedForZone = selections.filter((s) => s.zoneId === zoneId);
    if (alreadySelectedForZone.length > 0) {
      setSelections((prev) => prev.filter((s) => s.zoneId !== zoneId));
    } else {
      // Pick the primary (first) service for that zone
      setSelections((prev) => [
        ...prev,
        { serviceId: zoneServices[0].id, zoneId },
      ]);
    }
    setSelectedSlot(null);
  };

  const applyPackage = (packageId: string) => {
    const pkg = catalog.packages.find((p) => p.id === packageId);
    if (!pkg) return;
    setSelections(pkg.items.map((item) => ({ ...item })));
    setSelectedSlot(null);
    setExploded(true);
  };

  // Fetch available UTC slots whenever Step 2 parameters or revision change
  useEffect(() => {
    if (quote.totalMinutes <= 0) return;
    let active = true;

    Promise.resolve()
      .then(() => {
        if (active) setSlotsLoading(true);
        return source.getSlots({
          dateUtc,
          durationMinutes: quote.totalMinutes,
          watchmakerId,
        });
      })
      .then((nextSlots) => {
        if (!active) return;
        setSlots(nextSlots);
        setSelectedSlot((prev) => {
          if (!prev) return null;
          return (
            nextSlots.find(
              (s) =>
                s.startsAt === prev.startsAt &&
                (watchmakerId === 'any' || s.watchmakerId === prev.watchmakerId),
            ) ?? null
          );
        });
      })
      .finally(() => {
        if (active) setSlotsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    source,
    dateUtc,
    quote.totalMinutes,
    watchmakerId,
    snapshot?.session.revision,
  ]);

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSlot) {
      setStep(2);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    setSlotTakenError(false);

    try {
      const created = await source.createBooking({
        watchClass,
        items: selections,
        watchmakerId:
          watchmakerId === 'any' ? selectedSlot.watchmakerId : watchmakerId,
        startsAt: selectedSlot.startsAt,
        handoffMode,
        clientName,
        clientPhone,
        watchBrand,
        watchModel,
        watchReference,
        watchSerial,
        notes,
      });
      navigate(`/book/confirmed/${created.id}`);
    } catch (err) {
      if (err instanceof DataSourceError && err.code === 'slot_taken') {
        setSlotTakenError(true);
        setSelectedSlot(null);
        setSubmitError(err.message);
      } else {
        setSubmitError(
          err instanceof Error ? err.message : 'Unable to complete booking.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const zoneServices = catalog.services.filter((s) => s.scope === 'zone');
  const watchServices = catalog.services.filter((s) => s.scope === 'watch');

  const zoneDetail = (zoneId: ZoneId) => {
    const svc = zoneServices.find((item) => item.zones.includes(zoneId));
    if (!svc) return null;
    const { price } = calculateLineItem(catalog, watchClass, {
      serviceId: svc.id,
      zoneId,
    });
    return `${svc.name}, ${formatCurrency(price)}`;
  };

  const canGoStep2 = selections.length > 0;
  const canGoStep3 = canGoStep2 && selectedSlot !== null;

  const selectedWatchmaker = selectedSlot
    ? catalog.watchmakers.find((w) => w.id === selectedSlot.watchmakerId)
    : null;

  return (
    <div className="space-y-6 lg:pb-8">
      {/* Header + Stepper */}
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
        <div>
          <h1 className="font-display text-4xl font-medium tracking-tight text-text sm:text-5xl">
            {previous ? 'Book again' : 'Book a repair'}
          </h1>
          {previous && (
            <p className="mt-1.5 text-sm text-muted">
              {previous.watch.brand} {previous.watch.model}, last order{' '}
              {previous.number}
            </p>
          )}
        </div>

        <ol
          aria-label="Booking progress"
          className="-ml-1 flex shrink-0 items-center gap-5 text-sm sm:gap-7"
        >
          {[
            { num: 1 as const, label: 'Watch & work', enabled: true },
            { num: 2 as const, label: 'Time', enabled: canGoStep2 },
            { num: 3 as const, label: 'Details', enabled: canGoStep3 },
          ].map((s) => {
            const isCurrent = step === s.num;
            const isComplete = step > s.num;
            return (
              <li key={s.num}>
                <button
                  type="button"
                  disabled={!s.enabled}
                  onClick={() => s.enabled && goToStep(s.num)}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`inline-flex h-11 items-center gap-2 whitespace-nowrap px-1 transition-colors cursor-pointer disabled:cursor-not-allowed ${
                    isCurrent
                      ? 'font-medium text-text'
                      : isComplete
                        ? 'text-brass hover:text-text'
                        : 'text-muted enabled:hover:text-text'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${isCurrent || isComplete ? 'bg-brass' : 'bg-line'}`}
                    aria-hidden="true"
                  />
                  {s.label}
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Main 2-column grid: Left = 3D Watch Stage, Right = Single Unified Services & Price Panel */}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-14">
        <div className="min-w-0 space-y-5">
          {/* =============================================================== */}
          {/* STEP 1 LEFT: WATCH CLASS + 3D EXPLODED VIEW + SUBTLE PRESETS    */}
          {/* =============================================================== */}
          {step === 1 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-x-6">
                <ClassTabs value={watchClass} onChange={handleClassChange} />
                <div
                  role="radiogroup"
                  aria-label="Finish"
                  className="flex items-center"
                >
                  <span className="mr-2 text-xs text-muted">
                    {WATCH_EDITIONS.find((ed) => ed.id === editionId)?.name}
                  </span>
                  {WATCH_EDITIONS.filter((ed) => ed.watchClass === watchClass).map(
                    (ed) => (
                      <button
                        key={ed.id}
                        type="button"
                        role="radio"
                        aria-checked={editionId === ed.id}
                        aria-label={ed.name}
                        title={ed.name}
                        onClick={() => setEditionId(ed.id)}
                        className="grid h-11 w-9 cursor-pointer place-items-center rounded-full"
                      >
                        <span
                          className={`h-4 w-4 rounded-full border border-white/30 outline outline-1 outline-offset-[3px] ${
                            editionId === ed.id
                              ? 'outline-brass'
                              : 'outline-transparent'
                          }`}
                          style={{ backgroundColor: ed.swatchHex }}
                          aria-hidden="true"
                        />
                      </button>
                    ),
                  )}
                </div>
              </div>

              <WatchViewer3D
                watchClass={watchClass}
                editionId={editionId}
                selectedZones={selectedZones}
                focusedZone={focusedZone}
                exploded={exploded}
                onToggleExploded={() => setExploded((v) => !v)}
                onToggleZone={handleToggleZoneFromModel}
                zoneDetail={zoneDetail}
                stageClassName="h-[320px] sm:h-[420px] lg:h-[max(480px,calc(100vh-20rem))]"
              />
            </>
          )}

          {/* =============================================================== */}
          {/* STEP 2: WATCHMAKER, DATE, SLOTS & HANDOFF                       */}
          {/* =============================================================== */}
          {step === 2 && (
            <div className="space-y-6">
              {/* Watchmaker selection */}
              <div className="space-y-2.5">
                <div className="text-base font-medium text-text">
                  Watchmaker
                </div>
                <div
                  role="radiogroup"
                  aria-label="Watchmaker"
                  className="grid gap-2.5 sm:grid-cols-2"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={watchmakerId === 'any'}
                    onClick={() => {
                      setWatchmakerId('any');
                      setSelectedSlot(null);
                    }}
                    className={`rounded-[10px] border p-3.5 text-left transition-colors cursor-pointer ${
                      watchmakerId === 'any'
                        ? 'border-brass bg-brass-soft'
                        : 'border-transparent bg-white/[0.035] hover:bg-white/[0.07]'
                    }`}
                  >
                    <div className="text-sm font-semibold text-text">
                      Any watchmaker
                    </div>
                    <div className="mt-0.5 text-xs text-muted">
                      The earliest free time among all four
                    </div>
                  </button>

                  {catalog.watchmakers.map((wm) => {
                    const active = watchmakerId === wm.id;
                    return (
                      <button
                        key={wm.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          setWatchmakerId(wm.id);
                          setSelectedSlot(null);
                        }}
                        className={`rounded-[10px] border p-3.5 text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-brass bg-brass-soft'
                            : 'border-transparent bg-white/[0.035] hover:bg-white/[0.07]'
                        }`}
                      >
                        <div className="text-sm font-semibold text-text">
                          {wm.name}
                        </div>
                        <div className="mt-0.5 text-xs text-muted">
                          {wm.title}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Date selection (UTC) */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-base font-medium text-text">
                    Drop-off date, UTC
                  </span>
                  <input
                    type="date"
                    aria-label="Custom UTC intake date"
                    value={dateUtc}
                    min={dateChoices[0]}
                    onChange={(e) => {
                      if (e.target.value) {
                        setDateUtc(e.target.value);
                        setSelectedSlot(null);
                      }
                    }}
                    className="rounded-[6px] border border-line bg-raised px-2.5 py-2.5 lg:py-1 font-mono text-xs text-text"
                  />
                </div>

                <div className="flex gap-2 overflow-x-auto pb-1">
                  {dateChoices.map((d) => {
                    const active = dateUtc === d;
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setDateUtc(d);
                          setSelectedSlot(null);
                        }}
                        className={`shrink-0 rounded-[6px] border px-3 py-3 lg:py-2 font-mono text-xs transition-colors cursor-pointer ${
                          active
                            ? 'border-brass bg-brass text-bg font-medium'
                            : 'border-transparent bg-white/[0.035] text-muted hover:bg-white/[0.07] hover:text-text'
                        }`}
                      >
                        {formatUtcDate(`${d}T12:00:00.000Z`)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Available UTC slots */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-base font-medium text-text">
                    Free times on {formatUtcDate(`${dateUtc}T12:00:00.000Z`)}
                  </span>
                  <span className="font-mono text-[11px] text-muted tabular-nums">
                    {formatDuration(quote.totalMinutes)} of work
                  </span>
                </div>

                {slotsLoading ? (
                  <Panel className="p-6 text-sm text-muted">
                    Checking bench availability…
                  </Panel>
                ) : slots.length === 0 ? (
                  <Panel className="p-6 text-sm text-muted">
                    No free times for this watchmaker on{' '}
                    {formatUtcDate(`${dateUtc}T12:00:00.000Z`)}. Try another date or select &ldquo;Any watchmaker&rdquo;.
                  </Panel>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2 md:grid-cols-4">
                    {slots.map((slot) => {
                      const isSelected =
                        selectedSlot?.startsAt === slot.startsAt;
                      return (
                        <button
                          key={slot.startsAt}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => {
                            setSelectedSlot(slot);
                            setSlotTakenError(false);
                            setSubmitError(null);
                          }}
                          className={`rounded-[6px] border p-3 text-left font-mono transition-colors cursor-pointer ${
                            isSelected
                              ? 'border-brass bg-brass-soft'
                              : 'border-transparent bg-white/[0.035] hover:bg-white/[0.07]'
                          }`}
                        >
                          <div className="text-sm font-medium text-brass tabular-nums">
                            {formatUtcTime(slot.startsAt)}
                          </div>
                          <div className="mt-1 text-[11px] text-muted tabular-nums">
                            Ready: {formatUtcDateTime(slot.endsAt)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Handoff method */}
              <div className="space-y-2.5">
                <div className="text-base font-medium text-text">
                  How it gets to us
                </div>
                <div
                  role="radiogroup"
                  aria-label="Handoff method"
                  className="grid gap-2.5 sm:grid-cols-2"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={handoffMode === 'studio'}
                    onClick={() => setHandoffMode('studio')}
                    className={`flex items-start gap-3 rounded-[10px] border p-3.5 text-left transition-colors cursor-pointer ${
                      handoffMode === 'studio'
                        ? 'border-brass bg-brass-soft'
                        : 'border-transparent bg-white/[0.035] hover:bg-white/[0.07]'
                    }`}
                  >
                    <Building2
                      className="mt-0.5 h-4 w-4 text-brass shrink-0"
                      aria-hidden="true"
                    />
                    <div>
                      <div className="text-sm font-semibold text-text">
                        In-studio drop-off
                      </div>
                      <div className="mt-0.5 text-xs text-muted">
                        A watchmaker checks the watch with you
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={handoffMode === 'courier'}
                    onClick={() => setHandoffMode('courier')}
                    className={`flex items-start gap-3 rounded-[10px] border p-3.5 text-left transition-colors cursor-pointer ${
                      handoffMode === 'courier'
                        ? 'border-brass bg-brass-soft'
                        : 'border-transparent bg-white/[0.035] hover:bg-white/[0.07]'
                    }`}
                  >
                    <Truck
                      className="mt-0.5 h-4 w-4 text-brass shrink-0"
                      aria-hidden="true"
                    />
                    <div>
                      <div className="text-sm font-semibold text-text">
                        Insured courier
                      </div>
                      <div className="mt-0.5 text-xs text-muted">
                        Tamper-sealed transit box with tracked door pickup
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              <div className="flex justify-between pt-2">
                <Button variant="secondary" onClick={() => goToStep(1)}>
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Back to Services
                </Button>
                <Button
                  variant="primary"
                  disabled={!canGoStep3}
                  onClick={() => goToStep(3)}
                >
                  Continue to Details
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* STEP 3: CONTACT & WATCH DETAILS                                 */}
          {/* =============================================================== */}
          {step === 3 && (
            <form onSubmit={handleConfirmBooking} className="space-y-5">
              <p className="text-sm text-muted">
                This is a demo, so please don&rsquo;t enter real details.{' '}
                {owner.name
                  ? 'The sample below is ready to confirm.'
                  : 'Any name and a number like +1 (415) 555-0190 will do.'}
              </p>

              {submitError && (
                <Panel className="border-status-cancelled/50 bg-status-cancelled/10 p-4 space-y-3">
                  <div className="flex items-start gap-2 text-sm text-status-cancelled">
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{submitError}</span>
                  </div>
                  {slotTakenError && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setStep(2)}
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      Choose Another Time Slot (Services Preserved)
                    </Button>
                  )}
                </Panel>
              )}

              <div className="space-y-4 border-t border-line pt-6">
                <div className="text-base font-medium text-text">
                  Owner
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block space-y-1.5">
                    <span className="text-xs text-muted">Full name</span>
                    <input
                      type="text"
                      required
                      value={clientName}
                      onChange={(e) => setClientName(e.target.value)}
                      className="w-full rounded-[6px] border border-line bg-raised px-3 py-2 text-sm text-text"
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-xs text-muted">Phone number</span>
                    <input
                      type="tel"
                      required
                      value={clientPhone}
                      onChange={(e) => setClientPhone(e.target.value)}
                      placeholder="+1 (415) 555-0190"
                      className="w-full rounded-[6px] border border-line bg-raised px-3 py-2 font-mono text-sm text-text"
                    />
                  </label>
                </div>
              </div>

              <div className="space-y-4 border-t border-line pt-6">
                <div className="text-base font-medium text-text">
                  Watch
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <label className="block space-y-1.5">
                    <span className="text-xs text-muted">Brand</span>
                    <input
                      type="text"
                      required
                      value={watchBrand}
                      onChange={(e) => {
                        setWatchBrand(e.target.value);
                        setWatchDetailsEdited(true);
                      }}
                      className="w-full rounded-[6px] border border-line bg-raised px-3 py-2 text-sm text-text"
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-xs text-muted">Model</span>
                    <input
                      type="text"
                      required
                      value={watchModel}
                      onChange={(e) => {
                        setWatchModel(e.target.value);
                        setWatchDetailsEdited(true);
                      }}
                      className="w-full rounded-[6px] border border-line bg-raised px-3 py-2 text-sm text-text"
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-xs text-muted">
                      Reference (optional)
                    </span>
                    <input
                      type="text"
                      value={watchReference}
                      onChange={(e) => {
                        setWatchReference(e.target.value);
                        setWatchDetailsEdited(true);
                      }}
                      className="w-full rounded-[6px] border border-line bg-raised px-3 py-2 font-mono text-sm text-text"
                    />
                  </label>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs text-muted">
                    Serial number (optional). Adds this visit to the
                    watch&rsquo;s service history.
                  </span>
                  <input
                    type="text"
                    value={watchSerial}
                    maxLength={SERIAL_MAX_INPUT}
                    autoComplete="off"
                    onChange={(e) => setWatchSerial(e.target.value)}
                    className="w-full rounded-[6px] border border-line bg-raised px-3 py-2 font-mono text-sm text-text"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs text-muted">
                    Watchmaker note (optional)
                  </span>
                  <textarea
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Preserve vintage patina, do not polish case bevels..."
                    className="w-full rounded-[6px] border border-line bg-raised px-3 py-2 text-sm text-text"
                  />
                </label>
              </div>

              <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
                <Button variant="secondary" onClick={() => goToStep(2)}>
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Back to Schedule
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={submitting || !selectedSlot}
                >
                  {submitting ? 'Confirming…' : 'Confirm Booking'}
                  <Check className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </form>
          )}
        </div>

        {/* ================================================================= */}
        {/* SINGLE UNIFIED RIGHT PANEL (Services on Step 1 + Live Estimate)   */}
        {/* ================================================================= */}
        <aside className="lg:sticky lg:top-20">
          <div>
            {step === 1 && (
              <div className="pb-2">
                <div
                  role="group"
                  aria-label="Packages"
                  className="mb-3 grid grid-cols-3 gap-4"
                >
                  {catalog.packages.map((pkg) => {
                    const isActive = activePackageId === pkg.id;
                    return (
                      <button
                        key={pkg.id}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => applyPackage(pkg.id)}
                        className={`flex cursor-pointer flex-col justify-between border-t pt-3 pb-2 text-left transition-colors ${
                          isActive
                            ? 'border-brass text-text'
                            : 'border-line text-muted hover:border-white/40 hover:text-text'
                        }`}
                      >
                        <span className="block text-sm leading-snug">
                          {pkg.name}
                        </span>
                        <span className="mt-1 block font-mono text-sm text-text">
                          <RollingMoney
                            value={
                              calculatePackageQuote(catalog, pkg.id, watchClass)
                                .total
                            }
                          />
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="divide-y divide-line/70">
                  {[...zoneServices, ...watchServices].map((svc) => {
                    const zoneId =
                      svc.scope === 'zone' ? (svc.zones[0] ?? null) : null;
                    const priced = calculateLineItem(catalog, watchClass, {
                      serviceId: svc.id,
                      zoneId,
                    });
                    const checked = selectionKeys.has(
                      selectionKey({ serviceId: svc.id, zoneId }),
                    );
                    return (
                      <button
                        key={svc.id}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        onClick={() => toggleService(svc.id, zoneId)}
                        className={`flex min-h-11 w-full cursor-pointer items-center gap-3 py-2 text-left text-sm transition-colors ${
                          checked ? 'text-text' : 'text-muted hover:text-text'
                        }`}
                      >
                        <span className="min-w-0 flex-1">{svc.name}</span>
                        <span className="shrink-0 font-mono tabular-nums">
                          {formatCurrency(priced.price)}
                        </span>
                        <Check
                          className={`h-4 w-4 shrink-0 text-brass transition-opacity ${checked ? 'opacity-100' : 'opacity-0'}`}
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* No filter or transform on its parents: they would pin the bar to the card */}
            <div className="price-bar fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.08] bg-surface/95 px-4 py-3 backdrop-blur-md lg:static lg:border-line lg:bg-transparent lg:px-0 lg:py-6 lg:backdrop-blur-none space-y-3.5">
              <div className="flex items-center justify-between gap-4 font-mono tabular-nums lg:items-baseline">
                <div>
                  <div className="text-2xl font-medium text-text lg:text-5xl">
                    <RollingMoney value={quote.total} />
                  </div>
                  <div className="mt-1 text-xs text-muted">
                    {formatDuration(quote.totalMinutes)} on the bench
                  </div>
                </div>

                {step === 1 && (
                  <Button
                    variant="primary"
                    size="sm"
                    className="lg:hidden h-10 px-4"
                    disabled={!canGoStep2}
                    onClick={() => goToStep(2)}
                  >
                    Choose Time
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                )}

                {step > 1 && (
                  <button
                    type="button"
                    aria-expanded={breakdownOpen}
                    onClick={() => setBreakdownOpen((o) => !o)}
                    className="-my-3 inline-flex items-center gap-1 py-3 text-xs text-muted hover:text-text cursor-pointer"
                  >
                    <span>
                      {quote.items.length}{' '}
                      {quote.items.length === 1 ? 'item' : 'items'}
                    </span>
                    {breakdownOpen ? (
                      <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                )}
              </div>

              {step > 1 && breakdownOpen && (
                <ul className="space-y-1.5 border-t border-white/[0.06] pt-2.5 text-xs">
                  {quote.items.map((item) => (
                    <li
                      key={`${item.serviceId}-${item.zoneId ?? 'watch'}`}
                      className="flex items-start justify-between gap-2"
                    >
                      <span className="text-text/90">{item.serviceName}</span>
                      <span className="font-mono text-muted tabular-nums shrink-0">
                        {formatCurrency(item.price)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {selectedSlot && (
                <div className="hidden lg:block space-y-1 border-t border-white/[0.06] pt-2.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted">Watchmaker</span>
                    <span className="text-text font-medium">
                      {selectedWatchmaker?.name}
                    </span>
                  </div>
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="text-muted">Drop-off</span>
                    <span className="text-text">
                      {formatUtcDateTime(selectedSlot.startsAt)}
                    </span>
                  </div>
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="text-muted">Est. ready</span>
                    <span className="text-brass">
                      {formatUtcDateTime(selectedSlot.endsAt)}
                    </span>
                  </div>
                </div>
              )}

              {step === 1 && (
                <Button
                  variant="primary"
                  className="h-12 w-full max-lg:hidden"
                  disabled={!canGoStep2}
                  onClick={() => goToStep(2)}
                >
                  Choose Time
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

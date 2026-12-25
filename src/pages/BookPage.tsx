import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Package,
  Shield,
  Sparkles,
  Truck,
  Building2,
} from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import {
  calculateLineItem,
  calculatePackageQuote,
  calculateQuote,
} from '../domain/price.ts';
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
  type ServiceSelection,
  type TimeSlot,
  type WatchClassId,
  type ZoneId,
} from '../domain/types.ts';
import { WatchViewer3D } from '../components/watch/WatchViewer3D.tsx';
import { Panel } from '../components/ui/Panel.tsx';
import { Button } from '../components/ui/Button.tsx';

type BookingStep = 1 | 2 | 3;

const WATCH_PRESETS: Record<
  WatchClassId,
  { brand: string; model: string; reference: string }
> = {
  dress: {
    brand: 'Jaeger-LeCoultre',
    model: 'Master Ultra Thin',
    reference: 'Q1368430',
  },
  diver: {
    brand: 'Tudor',
    model: 'Black Bay 58',
    reference: 'M79030N-0001',
  },
  chronograph: {
    brand: 'Omega',
    model: 'Speedmaster Professional',
    reference: '310.30.42.50.01.001',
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
  const { source, catalog, snapshot } = useData();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // Resolve initial class & package from query string if provided
  const initialClass: WatchClassId = (() => {
    const param = searchParams.get('class');
    if (param === 'dress' || param === 'diver' || param === 'chronograph') {
      return param;
    }
    return 'chronograph';
  })();

  const initialSelections: ServiceSelection[] = (() => {
    const pkgId = searchParams.get('package');
    if (pkgId) {
      const pkg = catalog.packages.find((p) => p.id === pkgId);
      if (pkg) return pkg.items.map((item) => ({ ...item }));
    }
    return [{ serviceId: 'overhaul', zoneId: 'movement' }];
  })();

  const [step, setStep] = useState<BookingStep>(1);

  // Step 1 state
  const [watchClass, setWatchClass] = useState<WatchClassId>(initialClass);
  const [selections, setSelections] =
    useState<ServiceSelection[]>(initialSelections);
  const [exploded, setExploded] = useState(false);
  const [focusedZone, setFocusedZone] = useState<ZoneId | null>(null);
  const [breakdownOpen, setBreakdownOpen] = useState(false);

  // Step 2 state
  const [dateChoices] = useState<string[]>(() => getNextUtcDates(7));
  const [dateUtc, setDateUtc] = useState<string>(() => getNextUtcDates(1)[0]);
  const [watchmakerId, setWatchmakerId] = useState<string>('any');
  const [handoffMode, setHandoffMode] = useState<HandoffMode>('studio');
  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<TimeSlot | null>(null);

  // Step 3 state (pre-filled fictional international demo data)
  const [clientName, setClientName] = useState('Oliver Sterling');
  const [clientPhone, setClientPhone] = useState('+1 (415) 555-0190');
  const [watchBrand, setWatchBrand] = useState(WATCH_PRESETS[initialClass].brand);
  const [watchModel, setWatchModel] = useState(WATCH_PRESETS[initialClass].model);
  const [watchReference, setWatchReference] = useState(
    WATCH_PRESETS[initialClass].reference,
  );
  const [notes, setNotes] = useState('');
  const [watchDetailsEdited, setWatchDetailsEdited] = useState(false);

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

  const canGoStep2 = selections.length > 0;
  const canGoStep3 = canGoStep2 && selectedSlot !== null;

  const selectedWatchmaker = selectedSlot
    ? catalog.watchmakers.find((w) => w.id === selectedSlot.watchmakerId)
    : null;

  return (
    <div className="space-y-6 pb-24 lg:pb-8">
      {/* Header + Stepper */}
      <div className="flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-semibold text-text sm:text-4xl">
            Book Mechanical Service
          </h1>
          <p className="mt-1 text-xs text-muted sm:text-sm">
            Configure assemblies, choose your watchmaker &amp; UTC slot, and
            confirm in under a minute.
          </p>
        </div>

        <ol
          aria-label="Booking progress"
          className="flex items-center gap-1.5 font-mono text-xs"
        >
          {[
            { num: 1 as const, label: 'Watch & Services', enabled: true },
            { num: 2 as const, label: 'Time & Master', enabled: canGoStep2 },
            { num: 3 as const, label: 'Details', enabled: canGoStep3 },
          ].map((s) => {
            const isCurrent = step === s.num;
            const isComplete = step > s.num;
            return (
              <li key={s.num}>
                <button
                  type="button"
                  disabled={!s.enabled}
                  onClick={() => s.enabled && setStep(s.num)}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`inline-flex items-center gap-1.5 rounded-[6px] border px-2.5 py-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    isCurrent
                      ? 'border-brass bg-brass text-bg font-medium'
                      : isComplete
                        ? 'border-brass/40 bg-brass-soft text-brass hover:border-brass'
                        : 'border-line bg-surface text-muted hover:text-text'
                  }`}
                >
                  <span>0{s.num}</span>
                  <span className="hidden sm:inline">{s.label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Main 2-column grid (Content + Sticky Summary) */}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px] lg:items-start">
        <div className="min-w-0 space-y-6">
          {/* =============================================================== */}
          {/* STEP 1: WATCH CLASS, 3D EXPLODED VIEW & SERVICES                */}
          {/* =============================================================== */}
          {step === 1 && (
            <>
              {/* Watch class selector */}
              <div className="space-y-2.5">
                <div className="text-xs font-medium uppercase tracking-wider text-muted">
                  1. Select Watch Class
                </div>
                <div
                  role="radiogroup"
                  aria-label="Watch class"
                  className="grid gap-2.5 sm:grid-cols-3"
                >
                  {catalog.watchClasses.map((wc) => {
                    const active = watchClass === wc.id;
                    return (
                      <button
                        key={wc.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => handleClassChange(wc.id)}
                        className={`rounded-[10px] border p-3.5 text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-brass bg-brass-soft'
                            : 'border-line bg-surface hover:border-brass/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-text">
                            {wc.name}
                          </span>
                          <span className="font-mono text-[11px] text-brass tabular-nums">
                            {wc.caseMm}mm
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-muted">{wc.subtitle}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3D Watch + Accessible Assembly List */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <span className="text-xs font-medium uppercase tracking-wider text-muted">
                    2. Inspect &amp; Select Assemblies
                  </span>
                  <span className="font-mono text-[11px] text-muted">
                    Click 3D layers or use list below
                  </span>
                </div>

                <WatchViewer3D
                  watchClass={watchClass}
                  selectedZones={selectedZones}
                  focusedZone={focusedZone}
                  exploded={exploded}
                  onToggleExploded={() => setExploded((v) => !v)}
                  onToggleZone={handleToggleZoneFromModel}
                />

                {/* Keyboard-accessible assembly quick-strip */}
                <div
                  role="group"
                  aria-label="Watch assemblies"
                  className="grid grid-cols-2 gap-2 sm:grid-cols-5"
                >
                  {catalog.zones.map((zone) => {
                    const active = selectedZones.includes(zone.id);
                    return (
                      <button
                        key={zone.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleToggleZoneFromModel(zone.id)}
                        className={`rounded-[6px] border px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                          active
                            ? 'border-brass bg-brass-soft text-text'
                            : 'border-line bg-surface text-muted hover:border-brass/50 hover:text-text'
                        }`}
                      >
                        <div className="font-mono text-[10px] text-brass">
                          0{zone.layerOrder}
                        </div>
                        <div className="mt-0.5 font-medium truncate">
                          {zone.name}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Curated Packages */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted">
                  <Sparkles className="h-3.5 w-3.5 text-brass" aria-hidden="true" />
                  Quick Packages
                </div>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  {catalog.packages.map((pkg) => {
                    const pkgQuote = calculatePackageQuote(
                      catalog,
                      pkg.id,
                      watchClass,
                    );
                    const isActive = activePackageId === pkg.id;
                    return (
                      <button
                        key={pkg.id}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => applyPackage(pkg.id)}
                        className={`flex flex-col justify-between rounded-[10px] border p-3.5 text-left transition-colors cursor-pointer ${
                          isActive
                            ? 'border-brass bg-brass-soft'
                            : 'border-line bg-surface hover:border-brass/50'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-text">
                              {pkg.name}
                            </span>
                            {isActive && (
                              <Check
                                className="h-4 w-4 text-brass shrink-0"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                          <p className="mt-1 text-[11px] leading-relaxed text-muted">
                            {pkg.tagline}
                          </p>
                        </div>
                        <div className="mt-3 flex items-baseline justify-between border-t border-line/70 pt-2.5 font-mono text-xs tabular-nums">
                          <span className="text-brass font-medium">
                            {formatCurrency(pkgQuote.total)}
                          </span>
                          <span className="text-muted">
                            {formatDuration(pkgQuote.totalMinutes)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Zone-Specific Services */}
              <div className="space-y-2.5">
                <div className="text-xs font-medium uppercase tracking-wider text-muted">
                  3. Assembly Services
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {zoneServices.map((svc) => {
                    const zoneId = svc.zones[0];
                    const zone = catalog.zones.find((z) => z.id === zoneId);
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
                        className={`flex flex-col justify-between rounded-[10px] border p-3.5 text-left transition-colors cursor-pointer ${
                          checked
                            ? 'border-brass bg-brass-soft'
                            : 'border-line bg-surface hover:border-brass/50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-mono text-[10px] uppercase tracking-wider text-brass">
                              {zone?.name}
                            </div>
                            <div className="mt-0.5 text-sm font-medium text-text">
                              {svc.name}
                            </div>
                          </div>
                          <span
                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border ${
                              checked
                                ? 'border-brass bg-brass text-bg'
                                : 'border-line bg-bg'
                            }`}
                            aria-hidden="true"
                          >
                            {checked && <Check className="h-3 w-3" />}
                          </span>
                        </div>

                        <p className="mt-1.5 text-xs leading-relaxed text-muted">
                          {svc.shortDescription}
                        </p>

                        <div className="mt-3 flex items-center justify-between font-mono text-xs tabular-nums">
                          <span className="text-text font-medium">
                            {formatCurrency(priced.price)}
                          </span>
                          <span className="text-muted">
                            {formatDuration(priced.minutes)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Whole-Watch Services */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted">
                  <Package className="h-3.5 w-3.5 text-brass" aria-hidden="true" />
                  Whole-Watch Services
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {watchServices.map((svc) => {
                    const priced = calculateLineItem(catalog, watchClass, {
                      serviceId: svc.id,
                      zoneId: null,
                    });
                    const checked = selectionKeys.has(
                      selectionKey({ serviceId: svc.id, zoneId: null }),
                    );

                    return (
                      <button
                        key={svc.id}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        onClick={() => toggleService(svc.id, null)}
                        className={`flex flex-col justify-between rounded-[10px] border p-3.5 text-left transition-colors cursor-pointer ${
                          checked
                            ? 'border-brass bg-brass-soft'
                            : 'border-line bg-surface hover:border-brass/50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="text-sm font-medium text-text">
                            {svc.name}
                          </div>
                          <span
                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border ${
                              checked
                                ? 'border-brass bg-brass text-bg'
                                : 'border-line bg-bg'
                            }`}
                            aria-hidden="true"
                          >
                            {checked && <Check className="h-3 w-3" />}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-muted">
                          {svc.shortDescription}
                        </p>
                        <div className="mt-3 flex items-center justify-between font-mono text-xs tabular-nums">
                          <span className="text-text font-medium">
                            {formatCurrency(priced.price)}
                          </span>
                          <span className="text-muted">
                            {formatDuration(priced.minutes)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* =============================================================== */}
          {/* STEP 2: WATCHMAKER, DATE, SLOTS & HANDOFF                       */}
          {/* =============================================================== */}
          {step === 2 && (
            <div className="space-y-6">
              {/* Watchmaker selection */}
              <div className="space-y-2.5">
                <div className="text-xs font-medium uppercase tracking-wider text-muted">
                  1. Choose Watchmaker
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
                        : 'border-line bg-surface hover:border-brass/50'
                    }`}
                  >
                    <div className="text-sm font-semibold text-text">
                      Any available master
                    </div>
                    <div className="mt-0.5 text-xs text-muted">
                      Fastest bench allocation across all 4 watchmakers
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
                            : 'border-line bg-surface hover:border-brass/50'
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
                  <span className="text-xs font-medium uppercase tracking-wider text-muted">
                    2. Select Intake Date (UTC)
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
                    className="rounded-[6px] border border-line bg-raised px-2.5 py-1 font-mono text-xs text-text"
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
                        className={`shrink-0 rounded-[6px] border px-3 py-2 font-mono text-xs transition-colors cursor-pointer ${
                          active
                            ? 'border-brass bg-brass text-bg font-medium'
                            : 'border-line bg-surface text-muted hover:border-brass/50 hover:text-text'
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
                  <span className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted">
                    <CalendarClock
                      className="h-3.5 w-3.5 text-brass"
                      aria-hidden="true"
                    />
                    3. Available Studio Slots ({dateUtc})
                  </span>
                  <span className="font-mono text-[11px] text-muted tabular-nums">
                    {formatDuration(quote.totalMinutes)} required
                  </span>
                </div>

                {slotsLoading ? (
                  <Panel className="p-6 text-sm text-muted">
                    Checking bench availability…
                  </Panel>
                ) : slots.length === 0 ? (
                  <Panel className="p-6 text-sm text-muted">
                    No open slots for this watchmaker on {dateUtc}. Try another
                    date or select &ldquo;Any available master&rdquo;.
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
                              : 'border-line bg-surface hover:border-brass/50'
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
                <div className="text-xs font-medium uppercase tracking-wider text-muted">
                  4. Watch Handoff Method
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
                        : 'border-line bg-surface hover:border-brass/50'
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
                        Personal bench intake &amp; live loupe inspection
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
                        : 'border-line bg-surface hover:border-brass/50'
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
                <Button variant="secondary" onClick={() => setStep(1)}>
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Back to Services
                </Button>
                <Button
                  variant="primary"
                  disabled={!canGoStep3}
                  onClick={() => setStep(3)}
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
              <div className="flex items-center gap-2 rounded-[6px] border border-brass/35 bg-brass-soft px-3.5 py-2.5 text-xs text-text">
                <Shield
                  className="h-4 w-4 text-brass shrink-0"
                  aria-hidden="true"
                />
                <span>
                  Demo mode — no real personal data required. Pre-filled sample
                  details are ready to confirm.
                </span>
              </div>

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

              <Panel className="p-5 space-y-4">
                <div className="text-xs font-medium uppercase tracking-wider text-muted">
                  Owner Contact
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
              </Panel>

              <Panel className="p-5 space-y-4">
                <div className="text-xs font-medium uppercase tracking-wider text-muted">
                  Timepiece Details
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
                      Reference / Serial (optional)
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
              </Panel>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <Button variant="secondary" onClick={() => setStep(2)}>
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Back to Schedule
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={submitting || !selectedSlot}
                >
                  {submitting ? 'Confirming…' : 'Confirm Service Booking'}
                  <Check className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </form>
          )}
        </div>

        {/* ================================================================= */}
        {/* STICKY LIVE SUMMARY SIDEBAR                                       */}
        {/* ================================================================= */}
        <aside className="lg:sticky lg:top-20">
          <Panel className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-muted">
                Service Estimate
              </span>
              <span className="font-mono text-xs text-brass">
                {catalog.watchClasses.find((c) => c.id === watchClass)?.name}
              </span>
            </div>

            <div className="flex items-baseline justify-between border-y border-line py-3.5 font-mono tabular-nums">
              <div>
                <div className="text-3xl font-semibold text-brass">
                  {formatCurrency(quote.total)}
                </div>
                <div className="mt-0.5 text-xs text-muted">
                  {quote.items.length} service(s) selected
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm font-medium text-text">
                  {formatDuration(quote.totalMinutes)}
                </div>
                <div className="text-[11px] text-muted">bench time</div>
              </div>
            </div>

            {/* Expandable line-item breakdown */}
            <div>
              <button
                type="button"
                aria-expanded={breakdownOpen}
                onClick={() => setBreakdownOpen((o) => !o)}
                className="flex w-full items-center justify-between text-xs font-medium text-muted hover:text-text cursor-pointer"
              >
                <span>Itemized breakdown</span>
                {breakdownOpen ? (
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
              </button>

              {breakdownOpen && (
                <ul className="mt-3 space-y-2 border-t border-line pt-3 text-xs">
                  {quote.items.length === 0 ? (
                    <li className="text-muted">No services selected yet.</li>
                  ) : (
                    quote.items.map((item) => (
                      <li
                        key={`${item.serviceId}-${item.zoneId ?? 'watch'}`}
                        className="flex items-start justify-between gap-2"
                      >
                        <span className="text-text/90">{item.serviceName}</span>
                        <span className="font-mono text-muted tabular-nums shrink-0">
                          {formatCurrency(item.price)}
                        </span>
                      </li>
                    ))
                  )}
                </ul>
              )}
            </div>

            {/* Selected schedule summary */}
            {selectedSlot && (
              <div className="rounded-[6px] border border-line bg-bg p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-muted">Master</span>
                  <span className="text-text font-medium">
                    {selectedWatchmaker?.name}
                  </span>
                </div>
                <div className="flex justify-between font-mono tabular-nums">
                  <span className="text-muted">Intake</span>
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
                <div className="flex justify-between">
                  <span className="text-muted">Handoff</span>
                  <span className="text-text">
                    {handoffMode === 'studio' ? 'In-studio' : 'Insured courier'}
                  </span>
                </div>
              </div>
            )}

            {step === 1 && (
              <Button
                variant="primary"
                className="w-full"
                disabled={!canGoStep2}
                onClick={() => setStep(2)}
              >
                Choose Watchmaker &amp; Slot
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
          </Panel>
        </aside>
      </div>
    </div>
  );
}

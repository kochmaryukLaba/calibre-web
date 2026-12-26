import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { ArrowRight, Check, Gauge, ShieldCheck, Wrench } from 'lucide-react';
import { useData } from '../../data/DataContext.tsx';
import { calculateQuote, encodeSelectionsParam } from '../../domain/price.ts';
import { formatDuration } from '../../domain/format.ts';
import type {
  ServiceSelection,
  WatchClassId,
  ZoneId,
} from '../../domain/types.ts';
import type { WatchEditionId } from '../watch/watchEditions.ts';
import { RollingMoney } from '../ui/RollingMoney.tsx';
import { Button } from '../ui/Button.tsx';

interface SymptomSpec {
  id: string;
  label: string;
  detail: string;
  selections: ReadonlyArray<ServiceSelection>;
  beforeTelemetry: {
    rate: number;
    amp: number;
    beat: number;
    wr: number;
    crystalNote: string;
  };
}

const SYMPTOMS: readonly SymptomSpec[] = [
  {
    id: 'slow_fast',
    label: 'Losing or gaining >10 s/day',
    detail: 'Congealed escapement lubricants & balance amplitude drop',
    selections: [
      { serviceId: 'overhaul', zoneId: 'movement' },
      { serviceId: 'pressure_test', zoneId: null },
    ],
    beforeTelemetry: {
      rate: -18.4,
      amp: 228,
      beat: 1.8,
      wr: 3,
      crystalNote: 'Intact optical dome',
    },
  },
  {
    id: 'scratched_crystal',
    label: 'Scratched or edge-chipped sapphire',
    detail: 'AR coating abrasion or impact fracture compromising seal',
    selections: [
      { serviceId: 'crystal_replace', zoneId: 'crystal' },
      { serviceId: 'pressure_test', zoneId: null },
    ],
    beforeTelemetry: {
      rate: -4.2,
      amp: 268,
      beat: 0.6,
      wr: 0,
      crystalNote: 'Edge fracture & AR scuffs',
    },
  },
  {
    id: 'low_reserve',
    label: 'Stops overnight / low power reserve',
    detail: 'Mainspring fatigue or gear-train pivot wear',
    selections: [
      { serviceId: 'overhaul', zoneId: 'movement' },
      { serviceId: 'ultrasonic', zoneId: null },
    ],
    beforeTelemetry: {
      rate: -24.0,
      amp: 196,
      beat: 2.3,
      wr: 5,
      crystalNote: 'Minor surface haze',
    },
  },
  {
    id: 'case_scuffs',
    label: 'Desk-diving scuffs & dulled case bevels',
    detail: '904L satin re-graining & mirror chamfer restoration',
    selections: [
      { serviceId: 'case_polish', zoneId: 'case_bracelet' },
      { serviceId: 'ultrasonic', zoneId: null },
    ],
    beforeTelemetry: {
      rate: -3.5,
      amp: 274,
      beat: 0.4,
      wr: 5,
      crystalNote: 'Clean AR sapphire',
    },
  },
  {
    id: 'bezel_crown',
    label: 'Stiff winding crown or bezel play',
    detail: 'Click-spring calibration & crown-tube gasket renewal',
    selections: [
      { serviceId: 'bezel_service', zoneId: 'bezel' },
      { serviceId: 'pressure_test', zoneId: null },
    ],
    beforeTelemetry: {
      rate: -5.8,
      amp: 262,
      beat: 0.7,
      wr: 2,
      crystalNote: 'Intact optical dome',
    },
  },
  {
    id: 'faded_lume',
    label: 'Faded hands lume or dial micro-dust',
    detail: 'Dial cleaning, hand alignment & Swiss Super-LumiNova relume',
    selections: [{ serviceId: 'dial_restore', zoneId: 'dial' }],
    beforeTelemetry: {
      rate: -6.1,
      amp: 260,
      beat: 0.8,
      wr: 5,
      crystalNote: 'Micro-dust beneath dome',
    },
  },
];

interface SymptomDiagnosticSectionProps {
  watchClass: WatchClassId;
  editionId: WatchEditionId;
  editionName: string;
}

export function SymptomDiagnosticSection({
  watchClass,
  editionId,
  editionName,
}: SymptomDiagnosticSectionProps) {
  const { catalog } = useData();
  const { hash } = useLocation();
  const sectionRef = useRef<HTMLElement>(null);

  // The router does not scroll to anchors, and the layout resets the scroll on every page change
  useEffect(() => {
    if (hash !== '#symptoms') return;
    const id = window.requestAnimationFrame(() =>
      sectionRef.current?.scrollIntoView({ block: 'start' }),
    );
    return () => window.cancelAnimationFrame(id);
  }, [hash]);

  const [selectedIds, setSelectedIds] = useState<string[]>([
    'slow_fast',
    'scratched_crystal',
  ]);
  const [comparePercent, setComparePercent] = useState(100); // 0 = Before, 100 = After

  const toggleSymptom = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((x) => x !== id) : prev;
      }
      return [...prev, id];
    });
  };

  // Deduplicate service selections across checked symptoms
  const mergedSelections = useMemo<ServiceSelection[]>(() => {
    const map = new Map<string, ServiceSelection>();
    for (const sym of SYMPTOMS) {
      if (!selectedIds.includes(sym.id)) continue;
      for (const sel of sym.selections) {
        // If full overhaul is present, skip standalone regulation
        const key = `${sel.serviceId}::${sel.zoneId ?? 'watch'}`;
        map.set(key, sel);
      }
    }
    const list = Array.from(map.values());
    const hasOverhaul = list.some((s) => s.serviceId === 'overhaul');
    return hasOverhaul
      ? list.filter((s) => s.serviceId !== 'regulation')
      : list;
  }, [selectedIds]);

  const quote = useMemo(
    () => calculateQuote(catalog, watchClass, mergedSelections),
    [catalog, watchClass, mergedSelections],
  );

  // Aggregate worst incoming telemetry across selected symptoms vs restored COSC bench target
  const incomingMetrics = useMemo(() => {
    const active = SYMPTOMS.filter((s) => selectedIds.includes(s.id));
    if (active.length === 0) {
      return { rate: -12.0, amp: 242, beat: 1.2, wr: 3 };
    }
    return {
      rate: Math.min(...active.map((a) => a.beforeTelemetry.rate)),
      amp: Math.min(...active.map((a) => a.beforeTelemetry.amp)),
      beat: Math.max(...active.map((a) => a.beforeTelemetry.beat)),
      wr: Math.min(...active.map((a) => a.beforeTelemetry.wr)),
    };
  }, [selectedIds]);

  const afterMetrics = { rate: 0.6, amp: 296, beat: 0.1, wr: 10 };
  const t = comparePercent / 100;
  const liveRate = incomingMetrics.rate + (afterMetrics.rate - incomingMetrics.rate) * t;
  const liveAmp = Math.round(
    incomingMetrics.amp + (afterMetrics.amp - incomingMetrics.amp) * t,
  );
  const liveBeat =
    incomingMetrics.beat + (afterMetrics.beat - incomingMetrics.beat) * t;
  const liveWr = Math.round(
    incomingMetrics.wr + (afterMetrics.wr - incomingMetrics.wr) * t,
  );

  const touchedZones = useMemo(() => {
    const zones = new Set<ZoneId>();
    for (const s of mergedSelections) {
      if (s.zoneId) zones.add(s.zoneId);
    }
    return Array.from(zones);
  }, [mergedSelections]);

  const bookingHref = `/book?class=${watchClass}&edition=${editionId}&services=${encodeURIComponent(
    encodeSelectionsParam(mergedSelections),
  )}`;

  return (
    <section
      ref={sectionRef}
      id="symptoms"
      aria-labelledby="diagnostic-heading"
      className="scroll-mt-24 border-t border-line"
    >
      <div className="py-14 sm:py-20">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-brass">
              Interactive Bench Diagnostic
            </p>
            <h2
              id="diagnostic-heading"
              className="mt-3 font-display text-3xl font-semibold leading-tight text-text sm:text-5xl"
            >
              Diagnose symptoms &amp; compare before/after
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">
              Check what your timepiece is experiencing. The studio bench
              calculates the exact mechanical scope, projected COSC timing
              recovery, and USD quote for{' '}
              <span className="text-text font-medium">{editionName}</span>.
            </p>
          </div>

        </div>

        <div className="mt-10 grid gap-8 lg:grid-cols-[7fr_5fr] lg:gap-12">
          {/* Left: Symptom checklist */}
          <div
            role="group"
            aria-label="Observed timepiece symptoms"
            className="grid gap-3 sm:grid-cols-2"
          >
            {SYMPTOMS.map((sym) => {
              const checked = selectedIds.includes(sym.id);
              return (
                <button
                  key={sym.id}
                  type="button"
                  aria-pressed={checked}
                  onClick={() => toggleSymptom(sym.id)}
                  className={`group flex flex-col justify-between rounded-[10px] border p-4 text-left transition-colors cursor-pointer ${
                    checked
                      ? 'border-brass bg-brass-soft/45'
                      : 'border-line bg-bg/70 hover:border-brass/45'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-sm font-medium text-text leading-snug">
                      {sym.label}
                    </span>
                    <span
                      className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] border transition-colors ${
                        checked
                          ? 'border-brass bg-brass text-bg'
                          : 'border-line bg-surface text-transparent'
                      }`}
                      aria-hidden="true"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-muted">
                    {sym.detail}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Right: Interactive Before/After Telemetry Comparator + Custom Scope Quote */}
          <div className="flex flex-col justify-between rounded-[12px] border border-line bg-bg p-5 sm:p-6">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-muted">
                  <Gauge className="h-3.5 w-3.5 text-brass" aria-hidden="true" />
                  Before / After Comparator
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-[5px] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
                    comparePercent >= 80
                      ? 'bg-status-ready/15 text-status-ready'
                      : 'bg-status-cancelled/15 text-status-cancelled'
                  }`}
                >
                  {comparePercent >= 80 ? 'COSC Regulated' : 'Unserviced Intake'}
                </span>
              </div>

              {/* Interactive Before/After scrub slider + quick presets */}
              <div className="mt-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => setComparePercent(0)}
                    className={`font-mono cursor-pointer ${
                      comparePercent < 50
                        ? 'text-status-cancelled font-semibold'
                        : 'text-muted hover:text-text'
                    }`}
                  >
                    0% · Incoming
                  </button>
                  <button
                    type="button"
                    onClick={() => setComparePercent(100)}
                    className={`font-mono cursor-pointer ${
                      comparePercent >= 50
                        ? 'text-status-ready font-semibold'
                        : 'text-muted hover:text-text'
                    }`}
                  >
                    100% · Overhauled
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={comparePercent}
                  aria-label="Scrub between incoming condition and overhauled chronometer state"
                  onChange={(e) => setComparePercent(Number(e.target.value))}
                  className="w-full accent-brass cursor-pointer"
                />
              </div>

              {/* 4 Live Interpolated Chronometer Metrics */}
              <dl className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-[8px] border border-line/80 bg-surface p-2.5">
                  <dt className="font-mono text-[10px] uppercase text-muted">
                    Daily Rate
                  </dt>
                  <dd
                    className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                      Math.abs(liveRate) <= 4
                        ? 'text-status-ready'
                        : 'text-status-cancelled'
                    }`}
                  >
                    {liveRate > 0
                      ? `+${liveRate.toFixed(1)}`
                      : liveRate.toFixed(1)}{' '}
                    s/d
                  </dd>
                </div>
                <div className="rounded-[8px] border border-line/80 bg-surface p-2.5">
                  <dt className="font-mono text-[10px] uppercase text-muted">
                    Amplitude
                  </dt>
                  <dd className="mt-1 font-mono text-sm font-semibold text-text tabular-nums">
                    {liveAmp}°
                  </dd>
                </div>
                <div className="rounded-[8px] border border-line/80 bg-surface p-2.5">
                  <dt className="font-mono text-[10px] uppercase text-muted">
                    Beat Error
                  </dt>
                  <dd className="mt-1 font-mono text-sm font-semibold text-text tabular-nums">
                    {liveBeat.toFixed(1)} ms
                  </dd>
                </div>
                <div className="rounded-[8px] border border-line/80 bg-surface p-2.5">
                  <dt className="font-mono text-[10px] uppercase text-muted">
                    Pressure
                  </dt>
                  <dd className="mt-1 font-mono text-sm font-semibold text-brass tabular-nums">
                    {liveWr} ATM
                  </dd>
                </div>
              </dl>

              {/* Recommended Operations Breakdown */}
              <div className="mt-5 border-t border-line pt-4">
                <div className="flex items-center justify-between text-xs text-muted">
                  <span className="inline-flex items-center gap-1.5 uppercase tracking-wider font-mono text-[11px]">
                    <Wrench className="h-3.5 w-3.5 text-brass" aria-hidden="true" />
                    Prescribed Bench Scope ({quote.items.length})
                  </span>
                  <span className="font-mono">
                    {touchedZones.length} assemblies
                  </span>
                </div>

                <ul className="mt-2.5 divide-y divide-line/60 text-xs">
                  {quote.items.map((item) => (
                    <li
                      key={`${item.serviceId}-${item.zoneId ?? 'w'}`}
                      className="flex items-center justify-between py-2"
                    >
                      <span className="text-text">{item.serviceName}</span>
                      <span className="font-mono text-muted tabular-nums">
                        ${item.price.toLocaleString('en-US')} ·{' '}
                        {formatDuration(item.minutes)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="mt-5 border-t border-line pt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-wider text-muted">
                  Estimated Total · {formatDuration(quote.totalMinutes)}
                </div>
                <div className="mt-0.5 flex items-baseline gap-2">
                  <RollingMoney
                    value={quote.total}
                    className="text-2xl font-semibold text-brass"
                  />
                  <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                    <ShieldCheck
                      className="h-3.5 w-3.5 text-status-ready"
                      aria-hidden="true"
                    />
                    24-mo warranty
                  </span>
                </div>
              </div>

              <Link to={bookingHref}>
                <Button variant="primary" className="h-11 w-full sm:w-auto px-5">
                  Book Prescribed Scope
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

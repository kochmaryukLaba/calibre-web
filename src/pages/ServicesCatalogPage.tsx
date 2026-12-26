import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, Check, Layers, Plus, Sparkles } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import {
  calculateLineItem,
  calculatePackageQuote,
  calculateQuote,
  encodeSelectionsParam,
} from '../domain/price.ts';
import { formatDuration } from '../domain/format.ts';
import type {
  ServiceSelection,
  WatchClassId,
  ZoneId,
} from '../domain/types.ts';
import { getDefaultEditionForClass } from '../components/watch/watchEditions.ts';
import { SymptomDiagnosticSection } from '../components/home/SymptomDiagnosticSection.tsx';
import { WatchSchematic2D } from '../components/watch/WatchSchematic2D.tsx';
import { Panel } from '../components/ui/Panel.tsx';
import { RollingMoney } from '../components/ui/RollingMoney.tsx';
import { Button } from '../components/ui/Button.tsx';

type ZoneFilter = 'all' | ZoneId | 'watch';

function selectionKey(s: ServiceSelection): string {
  return `${s.serviceId}::${s.zoneId ?? 'watch'}`;
}

export function ServicesCatalogPage() {
  const { catalog } = useData();
  const [watchClass, setWatchClass] = useState<WatchClassId>('chronograph');
  const [zoneFilter, setZoneFilter] = useState<ZoneFilter>('all');
  const [selections, setSelections] = useState<ServiceSelection[]>([
    { serviceId: 'overhaul', zoneId: 'movement' },
    { serviceId: 'pressure_test', zoneId: null },
  ]);

  const edition = getDefaultEditionForClass(watchClass);

  const selectedKeys = useMemo(
    () => new Set(selections.map(selectionKey)),
    [selections],
  );

  const toggleService = (sel: ServiceSelection) => {
    const key = selectionKey(sel);
    setSelections((prev) => {
      if (prev.some((p) => selectionKey(p) === key)) {
        return prev.length > 1
          ? prev.filter((p) => selectionKey(p) !== key)
          : prev;
      }
      // Replace regulation with overhaul or vice versa so movement services don't double-charge
      let next = [...prev];
      if (sel.serviceId === 'overhaul') {
        next = next.filter((p) => p.serviceId !== 'regulation');
      } else if (sel.serviceId === 'regulation') {
        next = next.filter((p) => p.serviceId !== 'overhaul');
      }
      next.push(sel);
      return next;
    });
  };

  const applyPackage = (pkgId: string) => {
    const pkg = catalog.packages.find((p) => p.id === pkgId);
    if (!pkg) return;
    setSelections(pkg.items.map((i) => ({ ...i })));
  };

  const catalogEntries = useMemo(() => {
    return catalog.services
      .map((svc) => {
        const zoneId: ZoneId | null =
          svc.scope === 'zone' ? (svc.zones[0] ?? null) : null;
        const zoneMeta = zoneId
          ? catalog.zones.find((z) => z.id === zoneId) ?? null
          : null;
        const selection: ServiceSelection = { serviceId: svc.id, zoneId };
        const item = calculateLineItem(catalog, watchClass, selection);
        return { svc, zoneId, zoneMeta, item, selection };
      })
      .filter(({ zoneId }) => {
        if (zoneFilter === 'all') return true;
        if (zoneFilter === 'watch') return zoneId === null;
        return zoneId === zoneFilter;
      });
  }, [catalog, watchClass, zoneFilter]);

  const quote = useMemo(
    () => calculateQuote(catalog, watchClass, selections),
    [catalog, watchClass, selections],
  );

  const selectedZones = useMemo(() => {
    const set = new Set<ZoneId>();
    for (const s of selections) {
      if (s.zoneId) set.add(s.zoneId);
    }
    return Array.from(set);
  }, [selections]);

  const handleToggleSchematicZone = (zId: ZoneId) => {
    // Pick primary service for clicked assembly on 2D schematic
    const svc = catalog.services.find(
      (s) => s.scope === 'zone' && s.zones.includes(zId),
    );
    if (svc) {
      toggleService({ serviceId: svc.id, zoneId: zId });
    }
  };

  const bookingUrl = `/book?class=${watchClass}&edition=${edition.id}&services=${encodeURIComponent(
    encodeSelectionsParam(selections),
  )}`;

  const filterChips: ReadonlyArray<{ id: ZoneFilter; label: string }> = [
    { id: 'all', label: 'All Operations (8)' },
    ...catalog.zones.map((z) => ({ id: z.id as ZoneFilter, label: z.name })),
    { id: 'watch', label: 'Whole-Watch Bench' },
  ];

  return (
    <div className="space-y-8">
      {/* Header & Watch Class Selector */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-brass">
            Atelier Service Tariff · USD
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold text-text sm:text-5xl">
            Horological Service Catalog
          </h1>
          <p className="mt-2.5 text-sm text-muted">
            Every operation scales transparently by calibre complexity and
            assembly architecture. Build a custom bench scope below and transfer
            it directly into 3D booking.
          </p>
        </div>

        {/* Watch Class Switcher */}
        <div
          role="group"
          aria-label="Calibre complexity class"
          className="inline-flex flex-wrap rounded-[8px] border border-line bg-surface p-1 gap-1 self-start"
        >
          {catalog.watchClasses.map((wc) => {
            const active = wc.id === watchClass;
            return (
              <button
                key={wc.id}
                type="button"
                aria-pressed={active}
                onClick={() => setWatchClass(wc.id)}
                className={`rounded-[6px] px-3.5 py-2 text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-brass text-bg font-medium'
                    : 'text-muted hover:text-text'
                }`}
              >
                <span className="block text-xs font-semibold">{wc.name}</span>
                <span
                  className={`block font-mono text-[10px] ${
                    active ? 'text-bg/80' : 'text-muted'
                  }`}
                >
                  {wc.caseMm}mm · ×{(wc.caliberFactor / 100).toFixed(2)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Curated Atelier Packages Quick-Apply Row */}
      <div className="grid gap-3 sm:grid-cols-3">
        {catalog.packages.map((pkg) => {
          const pkgQuote = calculatePackageQuote(catalog, pkg.id, watchClass);
          return (
            <Panel
              key={pkg.id}
              className="flex flex-col justify-between p-4 hover:border-brass/45 transition-colors"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-brass">
                    Curated Package
                  </span>
                  <span className="font-mono text-xs text-muted tabular-nums">
                    {formatDuration(pkgQuote.totalMinutes)}
                  </span>
                </div>
                <h2 className="mt-1 font-display text-2xl font-semibold text-text">
                  {pkg.name}
                </h2>
                <p className="mt-1 text-xs text-muted">{pkg.tagline}</p>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-line/70 pt-3">
                <RollingMoney
                  value={pkgQuote.total}
                  className="font-mono text-lg font-semibold text-text"
                />
                <button
                  type="button"
                  onClick={() => applyPackage(pkg.id)}
                  className="inline-flex items-center gap-1 rounded-[6px] border border-brass/45 px-2.5 py-1 text-xs font-medium text-brass hover:bg-brass hover:text-bg transition-colors cursor-pointer"
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  Load preset
                </button>
              </div>
            </Panel>
          );
        })}
      </div>

      {/* Assembly Filter Bar */}
      <div
        role="tablist"
        aria-label="Filter operations by watch assembly"
        className="flex flex-wrap gap-1.5 border-b border-line pb-4"
      >
        {filterChips.map((chip) => {
          const active = zoneFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setZoneFilter(chip.id)}
              className={`rounded-[6px] border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'border-brass bg-brass text-bg'
                  : 'border-line bg-surface text-muted hover:border-brass/45 hover:text-text'
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      {/* Main 2-Column Catalog + Live Scope Blueprint */}
      <div className="grid items-start gap-8 lg:grid-cols-[7fr_5fr]">
        {/* Left: Operations List */}
        <div className="space-y-3">
          {catalogEntries.map(({ svc, zoneMeta, item, selection }) => {
            const key = selectionKey(selection);
            const active = selectedKeys.has(key);
            return (
              <Panel
                key={key}
                className={`p-4 sm:p-5 transition-colors ${
                  active ? 'border-brass bg-brass-soft/25' : 'hover:border-brass/40'
                }`}
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1.5 max-w-xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded bg-raised px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brass">
                        <Layers className="h-3 w-3" aria-hidden="true" />
                        {zoneMeta ? zoneMeta.name : 'Whole Timepiece'}
                      </span>
                      <span className="font-mono text-[11px] text-muted tabular-nums">
                        {formatDuration(item.minutes)} bench time
                      </span>
                    </div>
                    <h3 className="text-base font-semibold text-text">
                      {svc.name}
                    </h3>
                    <p className="text-xs leading-relaxed text-muted">
                      {svc.shortDescription}
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:flex-col sm:items-end gap-2.5 shrink-0">
                    <RollingMoney
                      value={item.price}
                      className="font-mono text-xl font-semibold text-text"
                    />
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleService(selection)}
                      className={`inline-flex items-center gap-1.5 rounded-[6px] border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-brass bg-brass text-bg'
                          : 'border-line bg-raised text-text hover:border-brass/60'
                      }`}
                    >
                      {active ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Selected
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          Add to scope
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </Panel>
            );
          })}
        </div>

        {/* Right: Sticky Custom Scope Blueprint */}
        <Panel className="lg:sticky lg:top-20 p-5 space-y-5">
          <div className="flex items-center justify-between border-b border-line pb-3.5">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-brass">
                Custom Bench Scope
              </div>
              <h2 className="font-display text-2xl font-semibold text-text">
                {edition.name}
              </h2>
            </div>
            <span className="rounded-[6px] border border-line bg-raised px-2.5 py-1 font-mono text-xs text-muted tabular-nums">
              {quote.items.length} ops
            </span>
          </div>

          <WatchSchematic2D
            watchClass={watchClass}
            selectedZones={selectedZones}
            onToggleZone={handleToggleSchematicZone}
            borderless
          />

          <ul className="divide-y divide-line/70 border-y border-line py-1 text-xs">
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

          <div className="flex items-baseline justify-between">
            <div>
              <div className="font-mono text-[11px] uppercase tracking-wider text-muted">
                Estimated Total
              </div>
              <div className="font-mono text-xs text-muted tabular-nums">
                Duration: {formatDuration(quote.totalMinutes)}
              </div>
            </div>
            <RollingMoney
              value={quote.total}
              className="font-mono text-3xl font-semibold text-brass"
            />
          </div>

          <Link to={bookingUrl} className="block">
            <Button variant="primary" className="h-12 w-full">
              Continue to 3D Booking
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </Link>
        </Panel>
      </div>

      <SymptomDiagnosticSection
        watchClass={watchClass}
        editionId={edition.id}
        editionName={edition.name}
      />
    </div>
  );
}

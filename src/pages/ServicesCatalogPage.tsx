import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router';
import { ArrowRight, Check } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import {
  calculateLineItem,
  calculatePackageQuote,
  calculateQuote,
  encodeSelectionsParam,
} from '../domain/price.ts';
import { formatCurrency, formatDuration } from '../domain/format.ts';
import {
  SYMPTOMS,
  addWork,
  hasSymptomWork,
  removeSymptom,
} from '../domain/symptoms.ts';
import type {
  ServiceSelection,
  WatchClassId,
  ZoneId,
} from '../domain/types.ts';
import {
  getDefaultEditionForClass,
  getEditionById,
  type WatchEditionId,
} from '../components/watch/watchEditions.ts';
import { EditionPicker } from '../components/watch/EditionPicker.tsx';
import { ClassTabs } from '../components/watch/ClassTabs.tsx';
import { WatchViewer3D } from '../components/watch/WatchViewer3D.tsx';
import { RollingMoney } from '../components/ui/RollingMoney.tsx';
import { LinkButton } from '../components/ui/Button.tsx';

const sameWork = (a: ServiceSelection, b: ServiceSelection) =>
  a.serviceId === b.serviceId && a.zoneId === b.zoneId;

function Row({
  title,
  detail,
  price,
  minutes,
  active,
  onClick,
  large = false,
}: {
  title: string;
  detail: string;
  price?: number;
  minutes?: number;
  active: boolean;
  onClick: () => void;
  large?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className="group flex w-full cursor-pointer items-center gap-4 border-b border-line py-4 text-left sm:gap-6"
    >
      <span className="min-w-0 flex-1">
        <span
          className={`block transition-colors ${
            large ? 'font-display text-2xl font-medium sm:text-3xl' : 'text-base'
          } ${active ? 'text-brass' : 'text-text group-hover:text-brass'}`}
        >
          {title}
        </span>
        <span className="mt-1 block text-sm leading-relaxed text-muted">
          {detail}
        </span>
      </span>
      {price !== undefined && minutes !== undefined && (
        <span className="shrink-0 text-right font-mono tabular-nums">
          <RollingMoney value={price} className="block text-base text-text" />
          <span className="mt-1 block text-xs text-muted">
            {formatDuration(minutes)}
          </span>
        </span>
      )}
      <Check
        className={`h-4 w-4 shrink-0 text-brass transition-opacity ${active ? 'opacity-100' : 'opacity-0'}`}
        aria-hidden="true"
      />
    </button>
  );
}

export function ServicesCatalogPage() {
  const { catalog } = useData();
  const { hash } = useLocation();
  const [watchClass, setWatchClass] = useState<WatchClassId>('chronograph');
  const [exploded, setExploded] = useState(true);
  const [selections, setSelections] = useState<ServiceSelection[]>([
    { serviceId: 'overhaul', zoneId: 'movement' },
    { serviceId: 'pressure_test', zoneId: null },
  ]);
  const [pickedId, setPickedId] = useState<WatchEditionId>();
  const picked = getEditionById(pickedId, watchClass);
  const edition =
    picked.watchClass === watchClass
      ? picked
      : getDefaultEditionForClass(watchClass);

  // The router does not scroll to anchors, and the layout resets the scroll on every page change
  useEffect(() => {
    if (hash !== '#symptoms') return;
    const id = window.requestAnimationFrame(() =>
      document.getElementById('symptoms')?.scrollIntoView({ block: 'start' }),
    );
    return () => window.cancelAnimationFrame(id);
  }, [hash]);

  const jobs = useMemo(
    () =>
      catalog.services.map((svc) => {
        const selection: ServiceSelection = {
          serviceId: svc.id,
          zoneId: svc.scope === 'zone' ? (svc.zones[0] ?? null) : null,
        };
        return {
          svc,
          selection,
          item: calculateLineItem(catalog, watchClass, selection),
        };
      }),
    [catalog, watchClass],
  );
  const quote = useMemo(
    () => calculateQuote(catalog, watchClass, selections),
    [catalog, watchClass, selections],
  );
  const selectedZones = useMemo(
    () => [
      ...new Set(selections.flatMap((s) => (s.zoneId ? [s.zoneId] : []))),
    ],
    [selections],
  );

  const toggle = (selection: ServiceSelection) =>
    setSelections((prev) =>
      prev.some((s) => sameWork(s, selection))
        ? prev.filter((s) => !sameWork(s, selection))
        : addWork(prev, [selection]),
    );
  const jobForZone = (zoneId: ZoneId) =>
    jobs.find((job) => job.selection.zoneId === zoneId);

  const empty = selections.length === 0;
  const bookingUrl = `/book?class=${watchClass}&edition=${edition.id}&services=${encodeURIComponent(
    encodeSelectionsParam(selections),
  )}`;

  return (
    <div className="grid items-start gap-x-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="lg:col-start-1">
        <h1 className="font-display text-5xl font-medium leading-none tracking-tight text-text sm:text-7xl">
          Services
        </h1>
        <div className="mt-6">
          <ClassTabs value={watchClass} onChange={setWatchClass} />
          <EditionPicker
            watchClass={watchClass}
            value={edition.id}
            onChange={setPickedId}
          />
        </div>
      </div>

      {/* The watch and the total stay in view while the list scrolls */}
      <aside className="lg:sticky lg:top-20 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <WatchViewer3D
          watchClass={watchClass}
          editionId={edition.id}
          selectedZones={selectedZones}
          exploded={exploded}
          onToggleExploded={() => setExploded((v) => !v)}
          onToggleZone={(zoneId) => {
            const job = jobForZone(zoneId);
            if (job) toggle(job.selection);
          }}
          zoneDetail={(zoneId) => {
            const job = jobForZone(zoneId);
            return job
              ? `${job.svc.name}, ${formatCurrency(job.item.price)}`
              : null;
          }}
          stageClassName="h-[330px] lg:h-[max(380px,calc(100vh-19rem))]"
        />
        <div className="price-bar fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-4 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur-md lg:static lg:mt-6 lg:bg-transparent lg:px-0 lg:pt-6 lg:backdrop-blur-none">
          <div>
            <RollingMoney
              value={quote.total}
              className="block font-mono text-2xl font-medium leading-none text-text lg:text-5xl"
            />
            <div className="mt-1.5 text-xs text-muted">
              {empty
                ? 'Tap a part or pick a job'
                : `${formatDuration(quote.totalMinutes)} on the bench`}
            </div>
          </div>
          {!empty && (
            <LinkButton to={bookingUrl} variant="primary" className="h-12 px-6">
              Book this work
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </LinkButton>
          )}
        </div>
      </aside>

      <div className="lg:col-start-1">
        <section aria-label="Packages" className="mt-8">
          {catalog.packages.map((pkg) => {
            const price = calculatePackageQuote(catalog, pkg.id, watchClass);
            return (
              <Row
                key={pkg.id}
                large
                title={pkg.name}
                detail={pkg.tagline}
                price={price.total}
                minutes={price.totalMinutes}
                active={
                  pkg.items.length === selections.length &&
                  pkg.items.every((i) => selections.some((s) => sameWork(s, i)))
                }
                onClick={() => setSelections(pkg.items.map((i) => ({ ...i })))}
              />
            );
          })}
        </section>

        <section aria-labelledby="jobs-heading" className="mt-20">
          <h2
            id="jobs-heading"
            className="mb-4 font-display text-4xl font-medium tracking-tight text-text"
          >
            One job at a time
          </h2>
          {jobs.map(({ svc, selection, item }) => (
            <Row
              key={svc.id}
              title={svc.name}
              detail={svc.shortDescription}
              price={item.price}
              minutes={item.minutes}
              active={selections.some((s) => sameWork(s, selection))}
              onClick={() => toggle(selection)}
            />
          ))}
        </section>

        <section
          id="symptoms"
          aria-labelledby="symptoms-heading"
          className="mt-20 scroll-mt-24 pb-10"
        >
          <h2
            id="symptoms-heading"
            className="mb-4 font-display text-4xl font-medium tracking-tight text-text"
          >
            Not sure? Start with the symptoms
          </h2>
          {SYMPTOMS.map((symptom) => {
            const active = hasSymptomWork(selections, symptom);
            return (
              <Row
                key={symptom.id}
                title={symptom.label}
                detail={symptom.detail}
                active={active}
                onClick={() =>
                  setSelections((prev) =>
                    active
                      ? removeSymptom(prev, symptom)
                      : addWork(prev, symptom.selections),
                  )
                }
              />
            );
          })}
        </section>
      </div>
    </div>
  );
}

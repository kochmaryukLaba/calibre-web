import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import { calculatePackageQuote } from '../domain/price.ts';
import { formatCurrency, formatDuration } from '../domain/format.ts';
import type { WatchClassId, ZoneId } from '../domain/types.ts';
import { WatchViewer3D } from '../components/watch/WatchViewer3D.tsx';
import { Panel } from '../components/ui/Panel.tsx';
import { Button } from '../components/ui/Button.tsx';

export function HomePage() {
  const { catalog } = useData();
  const [heroClass, setHeroClass] = useState<WatchClassId>('chronograph');
  const [heroExploded, setHeroExploded] = useState(false);
  const [heroZones, setHeroZones] = useState<ZoneId[]>(['movement']);
  const [pkgClass, setPkgClass] = useState<WatchClassId>('chronograph');

  const toggleHeroZone = (zoneId: ZoneId) => {
    setHeroZones((prev) =>
      prev.includes(zoneId)
        ? prev.filter((z) => z !== zoneId)
        : [...prev, zoneId],
    );
  };

  return (
    <div className="space-y-16 pb-8">
      {/* Editorial Hero — Watch is the star, minimal copy */}
      <section className="grid items-center gap-8 lg:grid-cols-[1fr_1.35fr]">
        <div className="space-y-6">
          <div className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em] text-brass">
            <span className="h-1.5 w-1.5 rounded-full bg-ruby" aria-hidden="true" />
            Swiss-Standard Mechanical Atelier · Demo Project
          </div>

          <h1 className="font-display text-5xl font-semibold leading-[1.04] tracking-tight text-text sm:text-6xl">
            Precision restoration for mechanical calibres.
          </h1>

          <p className="max-w-md text-sm leading-relaxed text-muted sm:text-base">
            Inspect every assembly in 3D, select exact bench operations, and
            schedule your timepiece with a dedicated master watchmaker.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link to={`/book?class=${heroClass}`}>
              <Button variant="primary">
                Book Service
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </Link>

            <div
              role="group"
              aria-label="Preview watch class"
              className="inline-flex rounded-[6px] border border-line bg-surface p-0.5"
            >
              {catalog.watchClasses.map((wc) => (
                <button
                  key={wc.id}
                  type="button"
                  aria-pressed={heroClass === wc.id}
                  onClick={() => setHeroClass(wc.id)}
                  className={`rounded-[4px] px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    heroClass === wc.id
                      ? 'bg-raised text-brass'
                      : 'text-muted hover:text-text'
                  }`}
                >
                  {wc.id === 'dress'
                    ? 'Dress'
                    : wc.id === 'diver'
                      ? 'Diver'
                      : 'Chrono'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <WatchViewer3D
          watchClass={heroClass}
          selectedZones={heroZones}
          exploded={heroExploded}
          onToggleExploded={() => setHeroExploded((v) => !v)}
          onToggleZone={toggleHeroZone}
        />
      </section>

      {/* Curated Service Packages */}
      <section className="space-y-6 border-t border-line pt-12">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-3xl font-semibold text-text">
              Curated Service Packages
            </h2>
            <p className="mt-1 text-sm text-muted">
              Exact transparent pricing calculated by calibre complexity.
            </p>
          </div>

          <div
            role="group"
            aria-label="Package watch class"
            className="inline-flex rounded-[6px] border border-line bg-surface p-0.5 self-start sm:self-auto"
          >
            {catalog.watchClasses.map((wc) => (
              <button
                key={wc.id}
                type="button"
                aria-pressed={pkgClass === wc.id}
                onClick={() => setPkgClass(wc.id)}
                className={`rounded-[4px] px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  pkgClass === wc.id
                    ? 'bg-brass text-bg'
                    : 'text-muted hover:text-text'
                }`}
              >
                {wc.name}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {catalog.packages.map((pkg) => {
            const quote = calculatePackageQuote(catalog, pkg.id, pkgClass);
            return (
              <Panel
                key={pkg.id}
                className="flex flex-col justify-between p-6 transition-colors hover:border-brass/50"
              >
                <div>
                  <h3 className="font-display text-2xl font-semibold text-text">
                    {pkg.name}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-muted">
                    {pkg.tagline}
                  </p>
                  <ul className="mt-4 space-y-1.5 border-t border-line pt-4 text-xs text-muted">
                    {quote.items.map((item) => (
                      <li
                        key={`${item.serviceId}-${item.zoneId ?? 'watch'}`}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="truncate text-text/90">
                          {item.serviceName}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums shrink-0">
                          {formatCurrency(item.price)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-6 flex items-end justify-between border-t border-line pt-4">
                  <div className="font-mono tabular-nums">
                    <div className="text-2xl font-medium text-brass">
                      {formatCurrency(quote.total)}
                    </div>
                    <div className="text-[11px] text-muted">
                      {formatDuration(quote.totalMinutes)} bench time
                    </div>
                  </div>

                  <Link to={`/book?class=${pkgClass}&package=${pkg.id}`}>
                    <Button variant="secondary" size="sm">
                      Select
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </Link>
                </div>
              </Panel>
            );
          })}
        </div>
      </section>
    </div>
  );
}

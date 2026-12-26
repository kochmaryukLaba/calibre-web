import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import { calculatePackageQuote } from '../domain/price.ts';
import { formatDuration } from '../domain/format.ts';
import type { WatchClassId, ZoneId } from '../domain/types.ts';
import { HomeWatchStage } from '../components/home/HomeWatchStage.tsx';
import { SymptomDiagnosticSection } from '../components/home/SymptomDiagnosticSection.tsx';
import { WatchSchematic2D } from '../components/watch/WatchSchematic2D.tsx';
import {
  WATCH_EDITIONS,
  type WatchEditionId,
} from '../components/watch/watchEditions.ts';
import { RollingMoney } from '../components/ui/RollingMoney.tsx';
import { Button } from '../components/ui/Button.tsx';

const WORKFLOW_STEPS = [
  {
    title: 'Intake & Inspection',
    text: 'Every timepiece is logged on a 2D assembly schematic with micro-defect markers and baseline timegrapher readings before any caseback opens.',
  },
  {
    title: 'Disassembly & Ultrasonic',
    text: 'The movement is stripped to its mainplate, inspected under 10× optics, and cleaned in multi-stage Swiss ultrasonic baths.',
  },
  {
    title: 'Lubrication & Regulation',
    text: 'Fresh Moebius oils are applied to every jewel and pallet stone; endshake, beat error, and amplitude are tuned to factory tolerance.',
  },
  {
    title: '5-Position Timing Test',
    text: 'Each watch undergoes 10 ATM pressure certification and a 5-position chronometer stability check, delivered with a signed Timing Record.',
  },
] as const;

export function HomePage() {
  const { catalog } = useData();
  const [selectedEditionId, setSelectedEditionId] =
    useState<WatchEditionId>('chrono_anthracite');
  const activeEdition =
    WATCH_EDITIONS.find((e) => e.id === selectedEditionId) ?? WATCH_EDITIONS[0];
  const pkgClass: WatchClassId = activeEdition.watchClass;
  const [selectedPkgId, setSelectedPkgId] = useState<string>(
    catalog.packages[1]?.id ?? catalog.packages[0]?.id ?? 'full_overhaul',
  );

  const packagesWithQuotes = useMemo(
    () =>
      catalog.packages.map((pkg) => {
        const quote = calculatePackageQuote(catalog, pkg.id, pkgClass);
        const litZones = Array.from(
          new Set(
            pkg.items
              .map((item) => item.zoneId)
              .filter((z): z is ZoneId => z !== null),
          ),
        );
        return { pkg, quote, litZones };
      }),
    [catalog, pkgClass],
  );

  const activePackage =
    packagesWithQuotes.find((p) => p.pkg.id === selectedPkgId) ??
    packagesWithQuotes[0];

  return (
    <div className="bg-bg">
      {/* 1 & 2. Unified Single-WebGL 3D Stage (Hero + 4-Chapter Scroll Tour, locked 60 FPS) */}
      <HomeWatchStage
        editionId={selectedEditionId}
        onSelectEdition={setSelectedEditionId}
      />

      {/* 3. Editorial Packages Section — spacious Swiss horology layout, zero rectangular cards */}
      <section
        aria-labelledby="packages-heading"
        className="relative border-t border-white/[0.06]"
        style={{
          background:
            'radial-gradient(50% 60% at 24% 52%, rgba(212, 175, 106, 0.055) 0%, rgba(11, 12, 14, 0) 74%)',
        }}
      >
        <div className="mx-auto max-w-[1320px] px-4 py-20 sm:px-8 sm:py-28">
          <div className="max-w-xl">
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-brass">
              Transparent Atelier Pricing
            </p>
            <h2
              id="packages-heading"
              className="mt-3 font-display text-3xl font-semibold leading-tight text-text sm:text-5xl"
            >
              Price for your calibre
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-muted sm:text-base">
              Choose a watch class and service scope. The technical blueprint
              highlights every assembly touched; individual operations can be
              tailored in 3D during booking.
            </p>
          </div>

          <div className="mt-12 grid items-center gap-12 lg:grid-cols-[7fr_5fr] lg:gap-16">
            {/* Left: Floating borderless technical schematic */}
            <div className="-mx-2 sm:mx-0 lg:-ml-6">
              <WatchSchematic2D
                watchClass={pkgClass}
                selectedZones={activePackage?.litZones ?? []}
                interactive={false}
                borderless
              />
            </div>

            {/* Right: 6 Calibre Editions + open hairline radio rows with RollingMoney */}
            <div>
              <fieldset className="mb-8 flex flex-wrap gap-2">
                <legend className="mb-3 font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
                  Reference &amp; Calibre ({activeEdition.materialLabel})
                </legend>
                {WATCH_EDITIONS.map((ed) => {
                  const active = ed.id === selectedEditionId;
                  return (
                    <button
                      key={ed.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedEditionId(ed.id)}
                      className={`inline-flex items-center gap-2 rounded-[6px] px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-brass text-bg'
                          : 'border border-line bg-transparent text-muted hover:border-brass/45 hover:text-text'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/25"
                        style={{ backgroundColor: ed.swatchHex }}
                        aria-hidden="true"
                      />
                      <span>{ed.name}</span>
                    </button>
                  );
                })}
              </fieldset>

              <fieldset className="divide-y divide-line border-y border-line">
                <legend className="sr-only">Service package</legend>
                {packagesWithQuotes.map(({ pkg, quote }) => {
                  const checked = pkg.id === activePackage?.pkg.id;
                  return (
                    <label
                      key={pkg.id}
                      className="group grid cursor-pointer grid-cols-[1.25rem_1fr_auto] gap-x-4 py-5 transition-colors"
                    >
                      <input
                        type="radio"
                        name="home-package"
                        checked={checked}
                        onChange={() => setSelectedPkgId(pkg.id)}
                        className="mt-1.5 h-4 w-4 accent-brass cursor-pointer"
                      />
                      <span>
                        <span
                          className={`block font-display text-2xl font-semibold transition-colors ${
                            checked
                              ? 'text-brass'
                              : 'text-text group-hover:text-brass/80'
                          }`}
                        >
                          {pkg.name}
                        </span>
                        <span className="mt-1.5 block space-y-0.5 text-xs text-muted">
                          {quote.items.map((item) => (
                            <span
                              key={`${item.serviceId}-${item.zoneId ?? 'w'}`}
                              className="block"
                            >
                              {item.serviceName}
                            </span>
                          ))}
                        </span>
                      </span>
                      <span className="text-right font-mono tabular-nums">
                        <span className="block text-xl font-medium text-text">
                          <RollingMoney value={quote.total} />
                        </span>
                        <span className="mt-1 block text-xs text-muted">
                          {formatDuration(quote.totalMinutes)}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </fieldset>

              {activePackage && (
                <div className="mt-7">
                  <Link
                    to={`/book?class=${pkgClass}&edition=${selectedEditionId}&package=${activePackage.pkg.id}`}
                  >
                    <Button
                      variant="primary"
                      className="h-12 w-full px-7 sm:w-auto"
                    >
                      Book with {activePackage.pkg.name}
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 3.5 Interactive Symptom Diagnostic & Before/After Bench Comparator */}
      <SymptomDiagnosticSection
        watchClass={pkgClass}
        editionId={selectedEditionId}
        editionName={activeEdition.name}
      />

      {/* 4. Studio Workflow (halden-detailing 5fr/7fr editorial rhythm) */}
      <section
        aria-labelledby="workflow-heading"
        className="border-t border-line"
      >
        <div className="mx-auto grid max-w-[1320px] gap-10 px-4 py-20 sm:px-8 sm:py-28 lg:grid-cols-[5fr_7fr] lg:gap-16">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-brass">
              Atelier Protocol
            </p>
            <h2
              id="workflow-heading"
              className="mt-3 font-display text-3xl font-semibold leading-tight text-text sm:text-5xl"
            >
              Inside the watchmaker&apos;s bench
            </h2>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted sm:text-base">
              One master watchmaker owns your timepiece from intake diagnostics
              through final 5-position timing certification.
            </p>
          </div>

          <ol className="divide-y divide-line border-y border-line">
            {WORKFLOW_STEPS.map((step, index) => (
              <li
                key={step.title}
                className="grid grid-cols-[2.5rem_1fr] gap-x-4 py-6 sm:grid-cols-[3.5rem_13rem_1fr] sm:gap-x-6"
              >
                <span
                  aria-hidden="true"
                  className="font-display text-2xl text-brass/80"
                >
                  0{index + 1}
                </span>
                <h3 className="text-base font-medium text-text sm:text-lg">
                  {step.title}
                </h3>
                <p className="col-start-2 mt-2 max-w-[50ch] text-sm leading-relaxed text-muted sm:col-start-3 sm:mt-0.5">
                  {step.text}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 5. Calm, confident final CTA */}
      <section
        aria-labelledby="cta-heading"
        className="border-t border-line bg-surface"
        style={{
          backgroundImage:
            'radial-gradient(50% 120% at 84% 55%, rgba(212, 175, 106, 0.09) 0%, rgba(19, 21, 25, 0) 74%)',
        }}
      >
        <div className="mx-auto flex max-w-[1320px] flex-col gap-8 px-4 py-20 sm:px-8 sm:py-24 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2
              id="cta-heading"
              className="max-w-[18ch] font-display text-3xl font-semibold leading-tight text-text sm:text-5xl"
            >
              Explode the case and build your service order
            </h2>
            <p className="mt-4 max-w-xl text-sm text-muted sm:text-base">
              Select assemblies directly on the interactive 3D calibre. Exact
              USD pricing and UTC completion time calculate immediately.
            </p>
          </div>

          <Link to="/book" className="self-start lg:self-auto">
            <Button variant="primary" className="h-12 px-7">
              Select Assemblies in 3D
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </Link>
        </div>
      </section>
    </div>
  );
}

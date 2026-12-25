import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import { calculatePackageQuote } from '../domain/price.ts';
import { formatDuration } from '../domain/format.ts';
import type { WatchClassId, ZoneId } from '../domain/types.ts';
import { HeroLoupe } from '../components/hero/HeroLoupe.tsx';
import { WatchSchematic2D } from '../components/watch/WatchSchematic2D.tsx';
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
    text: 'Each watch undergoes pressure certification and a 5-position chronometer stability check, delivered with a signed Timing Certificate.',
  },
] as const;

export function HomePage() {
  const { catalog } = useData();
  const [pkgClass, setPkgClass] = useState<WatchClassId>('chronograph');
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
      {/* 1. Full-Bleed Wow Hero — seamless fade into page background */}
      <HeroLoupe />

      {/* 2. Packages: Zero boxed cards — live highlighted schematic left + open radio list right (halden-detailing rhythm) */}
      <section
        aria-labelledby="packages-heading"
        className="relative"
        style={{
          background:
            'radial-gradient(55% 65% at 22% 52%, rgba(212, 175, 106, 0.05) 0%, rgba(11, 12, 14, 0) 72%)',
        }}
      >
        <div className="mx-auto max-w-[1320px] px-4 py-20 sm:px-8 sm:py-28">
          <div className="max-w-xl">
            <h2
              id="packages-heading"
              className="font-display text-3xl font-semibold text-text sm:text-5xl"
            >
              Price for your calibre
            </h2>
            <p className="mt-3 text-sm text-muted sm:text-base">
              Pick a watch class and package. The schematic highlights which
              assemblies are serviced; every item can be adjusted in 3D.
            </p>
          </div>

          <div className="mt-10 grid items-center gap-10 lg:grid-cols-[7fr_5fr] lg:gap-16">
            {/* Left: Borderless live schematic lighting up the selected package's zones */}
            <div className="relative rounded-[16px] bg-white/[0.018] p-2 sm:p-4 shadow-[inset_0_0_40px_rgba(255,255,255,0.02)]">
              <WatchSchematic2D
                watchClass={pkgClass}
                selectedZones={activePackage?.litZones ?? []}
                interactive={false}
                borderless
              />
            </div>

            {/* Right: Class chips + clean borderless radio rows */}
            <div>
              <fieldset className="mb-7 flex flex-wrap gap-2">
                <legend className="mb-3 text-xs uppercase tracking-wider text-muted">
                  Watch class
                </legend>
                {catalog.watchClasses.map((wc) => {
                  const active = wc.id === pkgClass;
                  return (
                    <button
                      key={wc.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPkgClass(wc.id)}
                      className={`rounded-[6px] px-3.5 py-2 text-xs font-medium transition-all cursor-pointer ${
                        active
                          ? 'bg-brass text-bg shadow-[0_0_20px_rgba(212,175,106,0.25)]'
                          : 'bg-white/[0.04] text-muted hover:bg-white/[0.08] hover:text-text'
                      }`}
                    >
                      {wc.name}
                    </button>
                  );
                })}
              </fieldset>

              <fieldset className="divide-y divide-white/[0.06]">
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
                        className="mt-1 h-4 w-4 accent-brass cursor-pointer"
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
                        <span className="block text-lg font-medium text-text">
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
                    to={`/book?class=${pkgClass}&package=${activePackage.pkg.id}`}
                  >
                    <Button variant="primary" className="h-12 w-full px-7 sm:w-auto">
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

      {/* 3. Studio Workflow (pure typography & air, no boxes or sharp borders) */}
      <section aria-labelledby="workflow-heading">
        <div className="mx-auto grid max-w-[1320px] gap-10 px-4 py-20 sm:px-8 sm:py-28 lg:grid-cols-[5fr_7fr] lg:gap-16">
          <div>
            <h2
              id="workflow-heading"
              className="font-display text-3xl font-semibold text-text sm:text-5xl"
            >
              Inside the watchmaker&apos;s bench
            </h2>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted sm:text-base">
              One master watchmaker handles your timepiece from intake to final
              timing certification.
            </p>
          </div>

          <ol className="divide-y divide-white/[0.06]">
            {WORKFLOW_STEPS.map((step, index) => (
              <li
                key={step.title}
                className="grid grid-cols-[2.25rem_1fr] gap-x-4 py-6 first:pt-0 last:pb-0 sm:grid-cols-[3.5rem_13rem_1fr] sm:gap-x-6"
              >
                <span
                  aria-hidden="true"
                  className="font-display text-xl text-brass/85"
                >
                  0{index + 1}
                </span>
                <h3 className="text-base font-medium text-text sm:text-lg">
                  {step.title}
                </h3>
                <p className="col-start-2 mt-1.5 max-w-[50ch] text-sm leading-relaxed text-muted sm:col-start-3 sm:mt-0">
                  {step.text}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 4. Ambient Seamless Final CTA */}
      <section
        aria-labelledby="cta-heading"
        style={{
          background:
            'radial-gradient(55% 110% at 82% 55%, rgba(212, 175, 106, 0.08) 0%, rgba(11, 12, 14, 0) 74%)',
        }}
      >
        <div className="mx-auto flex max-w-[1320px] flex-col gap-6 px-4 py-20 sm:px-8 sm:py-24 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2
              id="cta-heading"
              className="max-w-[18ch] font-display text-3xl font-semibold leading-tight text-text sm:text-5xl"
            >
              Explode the case and build your service order
            </h2>
            <p className="mt-3 max-w-xl text-sm text-muted sm:text-base">
              Select assemblies directly on the 3D watch. Exact USD pricing and
              UTC completion time calculate immediately.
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

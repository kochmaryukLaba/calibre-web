import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import { calculatePackageQuote } from '../domain/price.ts';
import { formatCurrency, formatDuration } from '../domain/format.ts';
import type { WatchClassId } from '../domain/types.ts';
import { HeroLoupe } from '../components/hero/HeroLoupe.tsx';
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

function SoftDivider() {
  return (
    <div
      className="mx-auto h-px w-full max-w-[1320px] bg-gradient-to-r from-transparent via-white/[0.1] to-transparent"
      aria-hidden="true"
    />
  );
}

export function HomePage() {
  const { catalog } = useData();
  const [pkgClass, setPkgClass] = useState<WatchClassId>('chronograph');

  return (
    <div className="bg-bg">
      {/* 1. Full-Bleed Wow Hero — Loupe 2.5x + Live Timegrapher + Web Audio + Perform Overhaul */}
      <HeroLoupe />

      {/* 2. Curated Service Packages (open, borderless editorial layout with translucent surfaces) */}
      <section aria-labelledby="packages-heading" className="relative">
        <SoftDivider />
        <div className="mx-auto max-w-[1320px] px-4 py-16 sm:px-8 sm:py-24">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2
                id="packages-heading"
                className="font-display text-3xl font-semibold text-text sm:text-4xl"
              >
                Transparent pricing by calibre
              </h2>
              <p className="mt-2 max-w-xl text-sm text-muted sm:text-base">
                Choose your watch class and a curated bench package. Individual
                assemblies can be tailored in 3D during booking.
              </p>
            </div>

            <div
              role="group"
              aria-label="Watch class for package pricing"
              className="inline-flex self-start rounded-[8px] border border-white/[0.08] bg-white/[0.03] p-0.5 backdrop-blur-xs sm:self-auto"
            >
              {catalog.watchClasses.map((wc) => (
                <button
                  key={wc.id}
                  type="button"
                  aria-pressed={pkgClass === wc.id}
                  onClick={() => setPkgClass(wc.id)}
                  className={`rounded-[6px] px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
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

          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {catalog.packages.map((pkg) => {
              const quote = calculatePackageQuote(catalog, pkg.id, pkgClass);
              return (
                <div
                  key={pkg.id}
                  className="group relative flex flex-col justify-between rounded-[12px] border border-white/[0.06] bg-gradient-to-b from-white/[0.035] to-white/[0.01] p-6 transition-all duration-300 hover:border-brass/35 hover:from-brass/[0.05]"
                >
                  <div>
                    <h3 className="font-display text-2xl font-semibold text-text">
                      {pkg.name}
                    </h3>
                    <p className="mt-2 text-xs leading-relaxed text-muted">
                      {pkg.tagline}
                    </p>

                    <ul className="mt-6 space-y-2.5 pt-4 text-xs text-muted border-t border-white/[0.06]">
                      {quote.items.map((item) => (
                        <li
                          key={`${item.serviceId}-${item.zoneId ?? 'watch'}`}
                          className="flex items-center justify-between gap-2"
                        >
                          <span className="truncate text-text/85">
                            {item.serviceName}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums shrink-0 text-muted">
                            {formatCurrency(item.price)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-7 flex items-end justify-between border-t border-white/[0.06] pt-4">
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
                        Configure
                        <ArrowRight
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                      </Button>
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Studio Workflow (open typographic list without heavy boxes) */}
      <section aria-labelledby="workflow-heading">
        <SoftDivider />
        <div className="mx-auto grid max-w-[1320px] gap-10 px-4 py-16 sm:px-8 sm:py-24 lg:grid-cols-[5fr_7fr] lg:gap-16">
          <div>
            <h2
              id="workflow-heading"
              className="font-display text-3xl font-semibold text-text sm:text-4xl"
            >
              Inside the watchmaker&apos;s bench
            </h2>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted">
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
                  className="font-display text-xl text-brass/90"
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

      {/* 4. Soft Ambient Final CTA */}
      <section
        aria-labelledby="cta-heading"
        className="relative overflow-hidden"
        style={{
          background:
            'radial-gradient(60% 100% at 80% 50%, rgba(212, 175, 106, 0.07) 0%, rgba(11, 12, 14, 0) 75%)',
        }}
      >
        <SoftDivider />
        <div className="mx-auto flex max-w-[1320px] flex-col gap-6 px-4 py-16 sm:px-8 sm:py-20 lg:flex-row lg:items-end lg:justify-between">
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

import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import { calculatePackageQuote } from '../domain/price.ts';
import { formatDuration } from '../domain/format.ts';
import { HomeWatchStage } from '../components/home/HomeWatchStage.tsx';
import {
  WATCH_EDITIONS,
  type WatchEditionId,
} from '../components/watch/watchEditions.ts';
import { RollingMoney } from '../components/ui/RollingMoney.tsx';

export function HomePage() {
  const { catalog } = useData();
  const [editionId, setEditionId] =
    useState<WatchEditionId>('chrono_anthracite');
  const edition =
    WATCH_EDITIONS.find((e) => e.id === editionId) ?? WATCH_EDITIONS[0];
  const bookingHref = `/book?class=${edition.watchClass}&edition=${edition.id}`;

  return (
    <div className="bg-bg">
      <HomeWatchStage editionId={editionId} onSelectEdition={setEditionId} />

      <section aria-labelledby="packages-heading">
        <div className="mx-auto max-w-[1320px] px-4 py-24 sm:px-8 sm:py-40">
          <h2
            id="packages-heading"
            className="font-display text-5xl font-medium leading-none tracking-tight text-text sm:text-7xl"
          >
            Three ways back.
          </h2>
          <p className="mt-5 text-base text-muted">
            Prices for the {edition.name}.
          </p>

          <ul className="mt-14 border-t border-line sm:mt-20">
            {catalog.packages.map((pkg) => {
              const quote = calculatePackageQuote(
                catalog,
                pkg.id,
                edition.watchClass,
              );
              return (
                <li key={pkg.id} className="border-b border-line">
                  <Link
                    to={`${bookingHref}&package=${pkg.id}`}
                    className="group grid grid-cols-[1fr_auto] items-baseline gap-x-6 gap-y-2 py-8 sm:py-10 lg:grid-cols-[1fr_24rem_7rem_1.5rem]"
                  >
                    <span className="font-display text-2xl font-medium leading-tight text-text transition-colors group-hover:text-brass sm:text-4xl">
                      {pkg.name}
                    </span>
                    <span className="order-last col-span-2 max-w-[42ch] text-sm leading-relaxed text-balance text-muted lg:order-none lg:col-span-1">
                      {pkg.tagline}
                    </span>
                    <span className="text-right">
                      <RollingMoney
                        value={quote.total}
                        className="text-xl text-text sm:text-2xl"
                      />
                      <span className="mt-1 block text-xs text-muted">
                        {formatDuration(quote.totalMinutes)}
                      </span>
                    </span>
                    <ArrowRight
                      className="hidden h-5 w-5 self-center text-muted transition-[color,translate] duration-200 group-hover:translate-x-1 group-hover:text-brass lg:block"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              );
            })}
          </ul>

          <p className="mt-8 text-sm text-muted">
            Not sure what it needs?{' '}
            <Link
              to="/services#symptoms"
              className="text-text underline decoration-line underline-offset-4 transition-colors hover:decoration-brass"
            >
              Start with the symptoms
            </Link>
          </p>
        </div>
      </section>

      <section aria-labelledby="cta-heading" className="border-t border-line">
        <div className="mx-auto flex max-w-[1320px] flex-col items-center px-4 py-28 text-center sm:px-8 sm:py-48">
          <h2
            id="cta-heading"
            className="font-display text-5xl font-medium leading-none tracking-tight text-text sm:text-8xl"
          >
            Take yours apart.
          </h2>
          <p className="mt-6 max-w-[38ch] text-base leading-relaxed text-balance text-muted">
            Open the case in 3D, pick the work and see the price as you go.
          </p>
          <Link
            to={bookingHref}
            className="mt-10 inline-flex h-12 items-center rounded-[6px] bg-brass px-7 text-sm font-medium text-bg transition hover:brightness-105 active:brightness-95"
          >
            Book a repair
          </Link>
        </div>
      </section>
    </div>
  );
}

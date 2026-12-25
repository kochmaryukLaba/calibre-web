import { Link } from 'react-router';
import { ArrowRight, Clock, ShieldCheck } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import { calculatePackageQuote } from '../domain/price.ts';
import { formatCurrency, formatDuration } from '../domain/format.ts';
import { Panel } from '../components/ui/Panel.tsx';
import { Button } from '../components/ui/Button.tsx';

export function HomePage() {
  const { catalog, snapshot, orders, loading, error } = useData();

  if (loading) {
    return (
      <div className="py-12 text-sm text-muted">Loading studio catalog…</div>
    );
  }

  if (error) {
    return (
      <Panel className="p-6 border-status-cancelled/40">
        <p className="text-sm text-status-cancelled">{error}</p>
      </Panel>
    );
  }

  return (
    <div className="space-y-8">
      <section className="border-b border-line pb-8">
        <div className="inline-flex items-center gap-2 rounded-[6px] border border-line bg-surface px-2.5 py-1 font-mono text-xs text-muted">
          <span className="h-1.5 w-1.5 rounded-full bg-brass" aria-hidden="true" />
          Stage 1 Foundation · LocalSource Active · Session{' '}
          <span className="text-brass">{snapshot?.session.pairCode}</span>
        </div>

        <h1 className="mt-4 font-display text-4xl font-semibold tracking-tight text-text sm:text-5xl">
          Calibre Studio — Mechanical Watch Restoration
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted sm:text-base">
          Interactive 3D Hero with optical loupe, live timegrapher, and Web Audio
          escapement synthesis arrives in Stage 3. Below is live catalog pricing
          and active session telemetry from{' '}
          <code className="font-mono text-xs text-text">LocalSource</code>.
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link to="/book">
            <Button variant="primary">
              Open Booking Preview
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </Link>
          <Link to="/workshop">
            <Button variant="secondary">
              Open Workshop ({orders.length} orders)
            </Button>
          </Link>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-display text-2xl font-semibold text-text">
            Service Packages (Live Domain Formula)
          </h2>
          <span className="font-mono text-xs text-muted">
            {catalog.services.length} services · {catalog.watchmakers.length} watchmakers
          </span>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {catalog.packages.map((pkg) => {
            const dress = calculatePackageQuote(catalog, pkg.id, 'dress');
            const diver = calculatePackageQuote(catalog, pkg.id, 'diver');
            const chrono = calculatePackageQuote(catalog, pkg.id, 'chronograph');

            return (
              <Panel key={pkg.id} className="flex flex-col justify-between p-5">
                <div>
                  <h3 className="font-display text-xl font-semibold text-text">
                    {pkg.name}
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted">
                    {pkg.tagline}
                  </p>
                </div>

                <dl className="mt-5 space-y-2 border-t border-line pt-4 font-mono text-xs tabular-nums">
                  <div className="flex items-center justify-between">
                    <dt className="text-muted">Dress (38mm)</dt>
                    <dd className="text-text">
                      <span className="text-brass">
                        {formatCurrency(dress.total)}
                      </span>{' '}
                      · {formatDuration(dress.totalMinutes)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-muted">Diver / GMT (42mm)</dt>
                    <dd className="text-text">
                      <span className="text-brass">
                        {formatCurrency(diver.total)}
                      </span>{' '}
                      · {formatDuration(diver.totalMinutes)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-muted">Chronograph (41mm)</dt>
                    <dd className="text-text">
                      <span className="text-brass">
                        {formatCurrency(chrono.total)}
                      </span>{' '}
                      · {formatDuration(chrono.totalMinutes)}
                    </dd>
                  </div>
                </dl>
              </Panel>
            );
          })}
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <Panel className="p-5">
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted">
            <ShieldCheck className="h-4 w-4 text-brass" aria-hidden="true" />
            Watchmakers on Bench
          </div>
          <ul className="mt-3 divide-y divide-line">
            {catalog.watchmakers.map((wm) => (
              <li
                key={wm.id}
                className="flex items-center justify-between py-2.5 text-sm"
              >
                <span className="font-medium text-text">{wm.name}</span>
                <span className="text-xs text-muted">{wm.title}</span>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel className="p-5">
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted">
            <Clock className="h-4 w-4 text-brass" aria-hidden="true" />
            Studio Schedule Contract
          </div>
          <dl className="mt-3 space-y-2.5 text-sm">
            <div className="flex justify-between border-b border-line pb-2">
              <dt className="text-muted">Working hours</dt>
              <dd className="font-mono text-text tabular-nums">
                {catalog.studioHours.openHourUtc}:00–
                {catalog.studioHours.closeHourUtc}:00 UTC
              </dd>
            </div>
            <div className="flex justify-between border-b border-line pb-2">
              <dt className="text-muted">Last start slot</dt>
              <dd className="font-mono text-text tabular-nums">
                {catalog.studioHours.lastStartHourUtc}:00 UTC
              </dd>
            </div>
            <div className="flex justify-between border-b border-line pb-2">
              <dt className="text-muted">Catalog version</dt>
              <dd className="font-mono text-text tabular-nums">
                v{catalog.version}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">Active demo orders</dt>
              <dd className="font-mono text-brass tabular-nums">
                {orders.length} total
              </dd>
            </div>
          </dl>
        </Panel>
      </section>
    </div>
  );
}

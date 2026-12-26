import { useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  ArrowLeft,
  Award,
  Check,
  Copy,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import {
  ORDER_STATUS_LABELS,
  formatCurrency,
  formatDuration,
  formatRateSpd,
  formatUtcDate,
} from '../domain/format.ts';
import { meetsTimingTarget, warrantyUntil } from '../domain/passport.ts';
import { WatchSchematic2D } from '../components/watch/WatchSchematic2D.tsx';
import { Panel } from '../components/ui/Panel.tsx';
import { Button, LinkButton } from '../components/ui/Button.tsx';

export function ChronometerPassportPage() {
  const { id } = useParams();
  const { catalog, orders, snapshot, loading } = useData();
  const [copiedLink, setCopiedLink] = useState(false);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-sm text-muted">
        Generating Chronometer Passport…
      </div>
    );
  }

  const order = orders.find((o) => o.id === id || o.number === id);

  if (!order) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <Panel className="p-6 space-y-4">
          <h1 className="font-display text-2xl font-semibold text-text">
            Chronometer Passport Not Found
          </h1>
          <p className="text-sm text-muted">
            This service record may have been cleared after a demo reset.
          </p>
          <LinkButton to="/track" variant="secondary" size="sm">
              Open Order Tracker
            </LinkButton>
        </Panel>
      </div>
    );
  }

  const before = order.timingReadings.find((r) => r.stage === 'before');
  const after = order.timingReadings.find((r) => r.stage === 'after');
  const watchClassMeta =
    catalog.watchClasses.find((w) => w.id === order.watch.watchClass) ??
    catalog.watchClasses[0];

  const withinTolerance = after !== undefined && meetsTimingTarget(after);
  const warrantyEnd = warrantyUntil(order);
  const delivered = order.status === 'delivered';
  const cancelled = order.status === 'cancelled';
  const pending = 'px-2.5 py-2.5 font-normal text-muted sm:px-4';

  const noReading = delivered || cancelled ? 'Not tested' : 'Pending';

  const rateDelta = before && after ? after.rateSpd - before.rateSpd : null;
  const ampDelta =
    before && after ? after.amplitudeDeg - before.amplitudeDeg : null;

  const certCode = `CERT-${order.number}-${(snapshot?.session.pairCode ?? 'DEMO').slice(0, 4)}`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="mx-auto max-w-4xl py-2 space-y-6">
      {/* Screen Toolbar (hidden when printing to PDF) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <LinkButton to={`/track?order=${order.number}`} variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Tracker
            </LinkButton>
          <Link
            to={`/workshop?order=${order.id}`}
            className="font-mono text-xs text-muted hover:text-brass"
          >
            Edit in Workshop CRM →
          </Link>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={handleCopyLink}>
            {copiedLink ? (
              <>
                <Check className="h-3.5 w-3.5 text-status-ready" />
                <span className="text-status-ready">Link Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Copy Link</span>
              </>
            )}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => window.print()}
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Print / Save PDF
          </Button>
        </div>
      </div>

      {/* Printable service passport */}
      <article
        aria-label="Chronometer Service Passport"
        className="passport-sheet relative overflow-hidden rounded-[12px] border border-brass/55 bg-surface p-6 sm:p-10 shadow-2xl space-y-8 print:space-y-5"
      >
        {/* Top Masthead */}
        <div className="flex flex-col gap-4 border-b border-brass/30 pb-6 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-display text-2xl font-semibold tracking-[0.18em] text-brass">
                CALIBRE STUDIO
              </span>
              <span className="rounded border border-brass/40 px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider text-muted">
                Demo Project
              </span>
            </div>
            <h1 className="mt-2 font-display text-3xl font-semibold text-text sm:text-4xl print:text-3xl">
              Chronometer Service Passport
            </h1>
            <p className="mt-1 font-mono text-xs text-muted">
              {delivered
                ? 'Work done, timing in five positions and warranty'
                : 'Draft. It is completed when the watch goes back to its owner.'}
            </p>
          </div>

          <div className="sm:text-right font-mono text-xs space-y-1">
            <div className="text-brass font-semibold tabular-nums">
              {certCode}
            </div>
            <div className="text-muted">
              Order: <span className="text-text">{order.number}</span>
            </div>
            <div className="text-muted">
              Status:{' '}
              <span className="text-text">
                {ORDER_STATUS_LABELS[order.status]}
              </span>
            </div>
            <div className="text-muted tabular-nums">
              {cancelled
                ? 'Not issued'
                : `${order.deliveredAt ? 'Issued' : 'Expected'}: ${formatUtcDate(order.deliveredAt ?? order.endsAt)}`}
            </div>
          </div>
        </div>

        {/* Section 1: Timepiece & Ownership Dossier */}
        <div className="grid gap-4 rounded-[8px] border border-line bg-bg/55 p-4 sm:grid-cols-4 text-xs">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-wider text-muted">
              Watch
            </div>
            <div className="mt-1 text-sm font-semibold text-text">
              {order.watch.brand} {order.watch.model}
            </div>
            <div className="mt-0.5 font-mono text-muted">
              {order.watch.reference || 'No reference'}
            </div>
          </div>
          <div>
            <div className="font-mono text-[11px] uppercase tracking-wider text-muted">
              Type
            </div>
            <div className="mt-1 font-medium text-text">
              {watchClassMeta.name}
            </div>
            <div className="mt-0.5 font-mono text-muted">
              {watchClassMeta.caseMm} mm · Factor {watchClassMeta.caliberFactor}
            </div>
          </div>
          <div>
            <div className="font-mono text-[11px] uppercase tracking-wider text-muted">
              Owner
            </div>
            <div className="mt-1 font-medium text-text">{order.client.name}</div>
            <div className="mt-0.5 font-mono text-muted tabular-nums">
              {order.client.phone}
            </div>
          </div>
          <div>
            <div className="font-mono text-[11px] uppercase tracking-wider text-muted">
              Watchmaker
            </div>
            <div className="mt-1 font-medium text-text">
              {order.watchmaker.name}
            </div>
            <div className="mt-0.5 text-muted">{order.watchmaker.title}</div>
          </div>
        </div>

        {/* Section 2: Before / After Chronometer Proof Table */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-[0.15em] text-brass">
              01 · Timing and pressure test
            </h2>
            {withinTolerance ? (
              <span className="inline-flex items-center gap-1.5 rounded-[6px] border border-status-ready/40 bg-status-ready/10 px-2.5 py-1 font-mono text-[11px] font-medium text-status-ready">
                <Award className="h-3.5 w-3.5" aria-hidden="true" />
                Within -4/+6 s/day
              </span>
            ) : (
              <span className="font-mono text-[11px] text-muted">
                {after
                  ? 'Outside the target'
                  : cancelled
                    ? 'Not tested'
                    : delivered
                      ? 'No test recorded'
                      : 'Final test pending'}
              </span>
            )}
          </div>

          <div className="overflow-x-auto rounded-[8px] border border-line">
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead className="border-b border-line bg-raised/60 text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-2.5 py-2.5 sm:px-4">Parameter</th>
                  <th className="px-2.5 py-2.5 sm:px-4">On arrival</th>
                  <th className="px-2.5 py-2.5 sm:px-4">After Service</th>
                  <th className="hidden px-4 py-2.5 sm:table-cell">Change</th>
                  <th className="px-2.5 py-2.5 sm:px-4 text-right">Target</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                <tr>
                  <td className="px-2.5 py-2.5 sm:px-4 font-sans font-medium text-text">
                    Mean Daily Rate
                  </td>
                  <td className="px-2.5 py-2.5 sm:px-4 text-status-cancelled">
                    {before ? formatRateSpd(before.rateSpd) : 'Not logged'}
                  </td>
                  <td className={after ? 'px-2.5 py-2.5 font-semibold text-status-ready sm:px-4' : pending}>
                    {after ? formatRateSpd(after.rateSpd) : noReading}
                  </td>
                  <td className="hidden px-4 py-2.5 text-brass sm:table-cell">
                    {rateDelta !== null
                      ? `${rateDelta >= 0 ? '+' : ''}${rateDelta.toFixed(1)} s/day`
                      : '—'}
                  </td>
                  <td className="px-2.5 py-2.5 sm:px-4 text-right text-muted">
                    -4.0 to +6.0 s/day
                  </td>
                </tr>
                <tr>
                  <td className="px-2.5 py-2.5 sm:px-4 font-sans font-medium text-text">
                    Balance Amplitude
                  </td>
                  <td className="px-2.5 py-2.5 sm:px-4 text-muted">
                    {before ? `${before.amplitudeDeg}°` : '—'}
                  </td>
                  <td className={after ? 'px-2.5 py-2.5 font-semibold text-text sm:px-4' : pending}>
                    {after ? `${after.amplitudeDeg}°` : noReading}
                  </td>
                  <td className="hidden px-4 py-2.5 text-brass sm:table-cell">
                    {ampDelta !== null
                      ? `${ampDelta >= 0 ? '+' : ''}${ampDelta}° arc`
                      : '—'}
                  </td>
                  <td className="px-2.5 py-2.5 sm:px-4 text-right text-muted">
                    270° – 315°
                  </td>
                </tr>
                <tr>
                  <td className="px-2.5 py-2.5 sm:px-4 font-sans font-medium text-text">
                    Beat Error
                  </td>
                  <td className="px-2.5 py-2.5 sm:px-4 text-muted">
                    {before ? `${before.beatErrorMs.toFixed(1)} ms` : '—'}
                  </td>
                  <td className={after ? 'px-2.5 py-2.5 font-semibold text-text sm:px-4' : pending}>
                    {after ? `${after.beatErrorMs.toFixed(1)} ms` : noReading}
                  </td>
                  <td className="hidden px-4 py-2.5 text-brass sm:table-cell">
                    {before && after
                      ? `${(after.beatErrorMs - before.beatErrorMs).toFixed(1)} ms`
                      : '—'}
                  </td>
                  <td className="px-2.5 py-2.5 sm:px-4 text-right text-muted">
                    ≤ 0.6 ms
                  </td>
                </tr>
                <tr>
                  <td className="px-2.5 py-2.5 sm:px-4 font-sans font-medium text-text">
                    Static Pressure Test
                  </td>
                  <td className="px-2.5 py-2.5 sm:px-4 text-muted">
                    {before ? `${before.waterAtm} ATM` : '—'}
                  </td>
                  <td className={after ? 'px-2.5 py-2.5 font-semibold text-brass sm:px-4' : pending}>
                    {after ? `${after.waterAtm} ATM` : noReading}
                  </td>
                  <td className="hidden px-4 py-2.5 text-status-ready sm:table-cell">
                    {after && after.waterAtm >= 5
                      ? 'Passed'
                      : '—'}
                  </td>
                  <td className="px-2.5 py-2.5 sm:px-4 text-right text-muted">
                    ≥ 5 ATM (50m)
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Section 3: Technical Assembly Map & Completed Scope */}
        <div className="grid gap-6 md:grid-cols-2 print:grid-cols-2">
          <div className="space-y-2.5">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-[0.15em] text-brass">
              02 · Condition on arrival
            </h2>
            <div className="rounded-[8px] border border-line bg-bg/60 p-3">
              <WatchSchematic2D
                watchClass={order.watch.watchClass}
                marks={order.intakeMarks}
                selectedZones={order.items
                  .map((i) => i.zoneId)
                  .filter((z): z is NonNullable<typeof z> => z !== null)}
                interactive={false}
                borderless
              />
            </div>
            <p className="text-[11px] text-muted">
              {order.intakeMarks.length > 0
                ? `${order.intakeMarks.length} ${order.intakeMarks.length === 1 ? 'mark' : 'marks'} recorded before the case was opened.`
                : 'No marks on the case or crystal.'}
            </p>
          </div>

          <div className="flex flex-col justify-between space-y-4">
            <div className="space-y-2.5">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-[0.15em] text-brass">
                03 · {delivered ? 'Work done' : 'Agreed work'}
              </h2>
              <ul className="divide-y divide-line rounded-[8px] border border-line bg-bg/55 px-4 py-1 text-xs">
                {order.items.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <span className="font-medium text-text">
                      {item.serviceName}
                    </span>
                    <span className="shrink-0 font-mono text-muted tabular-nums">
                      {formatCurrency(item.price)} ·{' '}
                      {formatDuration(item.minutes)}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="flex items-center justify-between px-1 pt-1 text-xs">
                <span className="text-muted">
                  Bench time: {formatDuration(order.totalMinutes)}
                </span>
                <span className="font-mono text-base font-semibold text-brass tabular-nums">
                  Total: {formatCurrency(order.total)}
                </span>
              </div>
            </div>

            {/* Warranty & Master Watchmaker Sign-Off */}
            <div className="rounded-[8px] border border-brass/35 bg-brass-soft/20 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <ShieldCheck
                  className="mt-0.5 h-4 w-4 shrink-0 text-brass"
                  aria-hidden="true"
                />
                <div className="text-xs">
                  <div className="font-semibold text-text">
                    24-month service warranty
                  </div>
                  <p className="mt-0.5 leading-relaxed text-muted">
                    {warrantyEnd ? (
                      <>
                        Valid through{' '}
                        <span className="font-mono text-text">
                          {formatUtcDate(warrantyEnd)}
                        </span>
                        .{' '}
                      </>
                    ) : cancelled ? (
                      'This order was cancelled, so there is no warranty. '
                    ) : (
                      'Starts on the day you get the watch back. '
                    )}
                    {!cancelled &&
                      'Covers timing, lubrication and replaced gaskets under normal wear.'}
                  </p>
                </div>
              </div>

              <div className="flex items-end justify-between border-t border-brass/25 pt-3">
                <div>
                  {delivered ? (
                    <div className="whitespace-nowrap font-display text-xl italic text-brass">
                      {order.watchmaker.name}
                    </div>
                  ) : (
                    <div className="text-xs text-muted">Not signed yet</div>
                  )}
                  <div className="font-mono text-[11px] uppercase tracking-wider text-muted">
                    Watchmaker
                  </div>
                </div>
                <div className="text-right font-mono text-[11px] text-muted tabular-nums">
                  <div>CALIBRE STUDIO · DEMO PROJECT</div>
                  <div>VERIFY: {certCode}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </article>
    </div>
  );
}

import { formatRateSpd } from '../../domain/format.ts';
import type { TimingResult } from '../../domain/overview.ts';
import { RATE_TARGET } from '../../domain/passport.ts';

/** How far each watch ran from perfect time before the work, and where it ended up. */
export function AccuracyResults({
  results,
  onOpen,
}: {
  results: readonly TimingResult[];
  onOpen: (orderId: string) => void;
}) {
  const furthest = Math.max(...results.flatMap((r) => [Math.abs(r.before), Math.abs(r.after)]));
  const limit = Math.max(10, Math.ceil(furthest / 10) * 10);
  const at = (rate: number) => ((rate + limit) / (limit * 2)) * 100;
  const columns =
    'grid grid-cols-[1fr_auto] items-center gap-x-5 sm:grid-cols-[13rem_1fr_9.5rem]';
  const track = 'col-span-2 row-start-2 sm:col-span-1 sm:col-start-2 sm:row-start-1';

  return (
    <div>
      {results.map(({ order, before, after }) => (
        <button
          key={order.id}
          type="button"
          onClick={() => onOpen(order.id)}
          className={`${columns} w-full cursor-pointer rounded-[6px] text-left text-xs hover:bg-raised/60`}
        >
          <span className="truncate text-text">
            {order.watch.brand} {order.watch.model}
          </span>
          <span className={`${track} relative h-9`} aria-hidden="true">
            <span
              className="absolute inset-y-0 bg-status-ready/12"
              style={{
                left: `${at(RATE_TARGET.min)}%`,
                width: `${at(RATE_TARGET.max) - at(RATE_TARGET.min)}%`,
              }}
            />
            <span className="absolute inset-y-0 left-1/2 w-px bg-muted/50" />
            <span
              className="absolute top-1/2 h-0.5 -translate-y-1/2 bg-muted/40"
              style={{
                left: `${at(Math.min(before, after))}%`,
                width: `${Math.abs(at(before) - at(after))}%`,
              }}
            />
            <span
              className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-muted bg-surface"
              style={{ left: `${at(before)}%` }}
            />
            <span
              className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-brass"
              style={{ left: `${at(after)}%` }}
            />
          </span>
          <span className="text-right font-mono text-muted tabular-nums">
            <span className="sr-only">Before </span>
            {formatRateSpd(before).replace(' s/day', '')} →{' '}
            <span className="sr-only">after </span>
            <span className="text-text">{formatRateSpd(after)}</span>
          </span>
        </button>
      ))}
      <div className={`${columns} text-[11px] text-muted`} aria-hidden="true">
        <span className={`${track} flex justify-between pt-1 font-mono tabular-nums`}>
          <span>-{limit}</span>
          <span>0 s/day</span>
          <span>+{limit}</span>
        </span>
      </div>
    </div>
  );
}

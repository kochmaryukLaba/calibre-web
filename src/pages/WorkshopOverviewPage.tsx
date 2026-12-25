import { useData } from '../data/DataContext.tsx';
import { formatCurrency, formatPercent } from '../domain/format.ts';
import { Panel } from '../components/ui/Panel.tsx';

export function WorkshopOverviewPage() {
  const { kpi, loading, error } = useData();

  if (loading || !kpi) {
    return <div className="py-12 text-sm text-muted">Computing workshop KPIs…</div>;
  }

  if (error) {
    return (
      <Panel className="p-6 border-status-cancelled/40">
        <p className="text-sm text-status-cancelled">{error}</p>
      </Panel>
    );
  }

  const cards = [
    {
      label: '30-Day Revenue',
      value: formatCurrency(kpi.revenue30d),
      detail: `${kpi.deliveredCount30d} delivered orders`,
    },
    {
      label: 'Average Ticket',
      value: formatCurrency(kpi.averageTicket30d),
      detail: 'Delivered orders (last 30d)',
    },
    {
      label: 'Watchmaker Load (7d)',
      value: formatPercent(kpi.watchmakerLoad7dPct),
      detail: `${kpi.bookedMinutes7d} / ${kpi.availableMinutes7d} min`,
    },
    {
      label: 'Active Orders',
      value: String(kpi.activeOrdersCount),
      detail: 'Received through Ready',
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <span className="font-mono text-xs uppercase tracking-wider text-brass">
          Stage 4 Placeholder · Live KPI Engine
        </span>
        <h1 className="mt-1 font-display text-3xl font-semibold text-text">
          Workshop Overview
        </h1>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <Panel key={card.label} className="p-5">
            <div className="text-xs font-medium uppercase tracking-wider text-muted">
              {card.label}
            </div>
            <div className="mt-2 font-mono text-3xl font-medium text-brass tabular-nums">
              {card.value}
            </div>
            <div className="mt-1.5 font-mono text-xs text-muted tabular-nums">
              {card.detail}
            </div>
          </Panel>
        ))}
      </div>

      <Panel className="p-6">
        <p className="text-sm text-muted">
          Daily 30-day revenue chart (Recharts) will be rendered here in Stage 4
          from <code className="font-mono text-text">kpi.dailyRevenue30d</code>{' '}
          ({kpi.dailyRevenue30d.length} UTC daily buckets ready).
        </p>
      </Panel>
    </div>
  );
}

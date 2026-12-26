import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import { buildOrdersCsv, triggerCsvDownload } from '../domain/csvExport.ts';
import { formatCurrency, formatPercent } from '../domain/format.ts';
import { Panel } from '../components/ui/Panel.tsx';
import { Button } from '../components/ui/Button.tsx';
import { RollingMoney } from '../components/ui/RollingMoney.tsx';

export function WorkshopOverviewPage() {
  const { kpi, orders, loading, error } = useData();

  if (loading || !kpi) {
    return (
      <div className="py-12 text-sm text-muted">Computing workshop KPIs…</div>
    );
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
      value: <RollingMoney value={kpi.revenue30d} />,
      detail: `${kpi.deliveredCount30d} delivered orders`,
    },
    {
      label: 'Average Ticket',
      value: <RollingMoney value={kpi.averageTicket30d} />,
      detail: 'Delivered orders (30d)',
    },
    {
      label: 'Watchmaker Load (7d)',
      value: formatPercent(kpi.watchmakerLoad7dPct),
      detail: `${kpi.bookedMinutes7d.toLocaleString('en-US')} / ${kpi.availableMinutes7d.toLocaleString('en-US')} min`,
    },
    {
      label: 'Active Orders',
      value: String(kpi.activeOrdersCount),
      detail: 'Received through Ready',
    },
  ];

  const chartData = kpi.dailyRevenue30d.map((pt) => ({
    ...pt,
    shortDate: pt.date.slice(5), // MM-DD
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-semibold text-text">
            Workshop Overview
          </h1>
          <p className="mt-1 text-xs text-muted">
            Live studio telemetry computed in UTC from delivered and scheduled
            bench work.
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            triggerCsvDownload(
              'calibre-studio-all-orders.csv',
              buildOrdersCsv(orders),
            )
          }
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Export Orders CSV
        </Button>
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

      <Panel className="p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-text">
              Daily Delivered Revenue (Last 30 Days · UTC)
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Sum of delivered order totals grouped by UTC delivery date.
            </p>
          </div>
          <span className="font-mono text-xs text-brass tabular-nums">
            Total: <RollingMoney value={kpi.revenue30d} />
          </span>
        </div>

        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={chartData}
              margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
            >
              <defs>
                <linearGradient id="brassRevenueFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#D4AF6A" stopOpacity={0.32} />
                  <stop offset="95%" stopColor="#D4AF6A" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid
                stroke="#282C34"
                strokeDasharray="3 3"
                vertical={false}
              />
              <XAxis
                dataKey="shortDate"
                stroke="#8E95A0"
                tick={{ fill: '#8E95A0', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                tickLine={false}
                axisLine={{ stroke: '#282C34' }}
                minTickGap={22}
              />
              <YAxis
                stroke="#8E95A0"
                tick={{ fill: '#8E95A0', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v: number) => `$${v}`}
                width={58}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#131519',
                  borderColor: '#282C34',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontFamily: 'JetBrains Mono, monospace',
                }}
                labelStyle={{ color: '#8E95A0' }}
                formatter={(value) => [
                  formatCurrency(Number(value ?? 0)),
                  'Revenue',
                ]}
              />
              <Area
                type="monotone"
                dataKey="revenue"
                stroke="#D4AF6A"
                strokeWidth={2}
                fill="url(#brassRevenueFill)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Panel>
    </div>
  );
}

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCurrency, formatUtcDate } from '../../domain/format.ts';
import { moneyTicks, type RevenueWeek } from '../../domain/overview.ts';

const AXIS_TICK = { fill: '#8E95A0', fontSize: 11, fontFamily: 'JetBrains Mono' };

function shortDate(dateKey: string): string {
  return formatUtcDate(`${dateKey}T12:00:00.000Z`).split(',')[0];
}

/** Delivered revenue week by week. */
export function WeeklyRevenue({ weeks }: { weeks: readonly RevenueWeek[] }) {
  const ticks = moneyTicks(Math.max(...weeks.map((w) => w.revenue)));
  return (
    <div className="h-60 w-full lg:h-72">
      <ul className="sr-only">
        {weeks.map((w) => (
          <li key={w.from}>
            Week from {shortDate(w.from)}: {formatCurrency(w.revenue)}
          </li>
        ))}
      </ul>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={[...weeks]}
          margin={{ top: 12, right: 28, left: 0, bottom: 0 }}
          barCategoryGap={2}
          accessibilityLayer
        >
          <CartesianGrid stroke="#282C34" vertical={false} />
          <XAxis
            dataKey="from"
            tickFormatter={shortDate}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: '#282C34' }}
            minTickGap={36}
          />
          <YAxis
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            ticks={ticks}
            domain={[0, ticks[ticks.length - 1]]}
            tickFormatter={(v: number) => formatCurrency(v)}
            width={58}
          />
          <Tooltip
            separator=": "
            cursor={{ fill: '#FFFFFF', fillOpacity: 0.04 }}
            contentStyle={{
              backgroundColor: '#131519',
              borderColor: '#282C34',
              borderRadius: '8px',
              fontSize: '12px',
            }}
            labelStyle={{ color: '#8E95A0' }}
            itemStyle={{ color: '#F2F0EB' }}
            labelFormatter={(from) => `Week from ${shortDate(String(from))}`}
            formatter={(value, _name, item) => [
              `${formatCurrency(Number(value))}, ${(item.payload as RevenueWeek).count} delivered`,
              'Revenue',
            ]}
          />
          <Bar
            dataKey="revenue"
            fill="#D4AF6A"
            radius={[4, 4, 0, 0]}
            maxBarSize={24}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCurrency, formatUtcDate } from '../../domain/format.ts';
import { moneyTicks, type RevenuePoint } from '../../domain/overview.ts';

const AXIS_TICK = { fill: '#8E95A0', fontSize: 11, fontFamily: 'JetBrains Mono' };

function shortDate(dateKey: string): string {
  return formatUtcDate(`${dateKey}T12:00:00.000Z`).split(',')[0];
}

/** Running total of delivered orders; every dot is a day with a delivery. */
export function RevenueChart({ points }: { points: readonly RevenuePoint[] }) {
  const ticks = moneyTicks(points[points.length - 1]?.total ?? 0);
  return (
    <div className="h-60 w-full lg:h-72">
      <ul className="sr-only">
        {points
          .filter((p) => p.count > 0)
          .map((p) => (
            <li key={p.date}>
              {shortDate(p.date)}: {formatCurrency(p.revenue)}
            </li>
          ))}
      </ul>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={[...points]}
          margin={{ top: 12, right: 28, left: 0, bottom: 0 }}
          accessibilityLayer
        >
          <defs>
            <linearGradient id="revenue-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#D4AF6A" stopOpacity={0.28} />
              <stop offset="100%" stopColor="#D4AF6A" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#282C34" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={shortDate}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: '#282C34' }}
            minTickGap={48}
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
            cursor={{ stroke: '#8E95A0', strokeWidth: 1 }}
            contentStyle={{
              backgroundColor: '#131519',
              borderColor: '#282C34',
              borderRadius: '8px',
              fontSize: '12px',
            }}
            labelStyle={{ color: '#8E95A0' }}
            itemStyle={{ color: '#F2F0EB' }}
            labelFormatter={(date) => shortDate(String(date))}
            formatter={(value, _name, item) => {
              const day = item.payload as RevenuePoint;
              const added = day.count > 0 ? `, ${formatCurrency(day.revenue)} that day` : '';
              return [`${formatCurrency(Number(value))}${added}`, 'Total'];
            }}
          />
          <Area
            type="stepAfter"
            dataKey="total"
            stroke="#D4AF6A"
            strokeWidth={2}
            fill="url(#revenue-fill)"
            isAnimationActive={false}
            dot={({ cx, cy, payload, index }) =>
              (payload as RevenuePoint).count > 0 ? (
                <circle
                  key={index}
                  cx={cx}
                  cy={cy}
                  r={4}
                  fill="#D4AF6A"
                  stroke="#131519"
                  strokeWidth={2}
                />
              ) : (
                <g key={index} />
              )
            }
            activeDot={{ r: 5, fill: '#D4AF6A', stroke: '#131519', strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

import {
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatRateSpd, formatUtcDate } from '../../domain/format.ts';
import type { RatePoint } from '../../domain/watchHistory.ts';

const AXIS_TICK = {
  fill: '#8E95A0',
  fontSize: 11,
  fontFamily: 'JetBrains Mono',
};

/** One tick per January 1st, thinned out for long histories. */
function yearTicks(from: number, to: number): number[] {
  const first = new Date(from).getUTCFullYear() + 1;
  const last = new Date(to).getUTCFullYear();
  const step = Math.max(1, Math.ceil((last - first + 1) / 6));
  const ticks: number[] = [];
  for (let year = first; year <= last; year += step) {
    ticks.push(Date.UTC(year, 0, 1));
  }
  return ticks;
}

/** Round steps that always include zero. */
function rateTicks(rates: readonly number[]): number[] {
  const min = Math.min(0, ...rates);
  const max = Math.max(0, ...rates);
  const step = [5, 10, 20, 50, 100].find((s) => (max - min) / s <= 5) ?? 200;
  const ticks: number[] = [];
  const top = Math.max(1, Math.ceil(max / step));
  for (let i = Math.min(-1, Math.floor(min / step)); i <= top; i++) {
    ticks.push(i * step);
  }
  return ticks;
}

/** Daily rate across all visits: it drifts between services and returns after each one. */
export function RateTrend({ points }: { points: readonly RatePoint[] }) {
  const data = points.map((p) => ({ ...p, t: Date.parse(p.at) }));
  const from = data[0].t;
  const to = data[data.length - 1].t;
  const pad = Math.max((to - from) * 0.04, 86_400_000);
  const ticks = yearTicks(from, to);
  const yTicks = rateTicks(points.map((p) => p.rateSpd));
  const lastIndex = data.length - 1;
  // The last label sits on the side the line does not come from
  const falling =
    lastIndex > 0 && data[lastIndex].rateSpd <= data[lastIndex - 1].rateSpd;

  return (
    <div className="h-64 w-full sm:h-72">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={data}
          margin={{ top: 16, right: 16, left: 0, bottom: 0 }}
          accessibilityLayer
        >
          <CartesianGrid stroke="#282C34" vertical={false} />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={[from - pad, to + pad]}
            ticks={ticks.length > 0 ? ticks : [from, to]}
            tickFormatter={(t: number) =>
              ticks.length > 0
                ? String(new Date(t).getUTCFullYear())
                : formatUtcDate(new Date(t).toISOString()).split(',')[0]
            }
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: '#282C34' }}
          />
          <YAxis
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            width={38}
            ticks={yTicks}
            domain={[yTicks[0], yTicks[yTicks.length - 1]]}
          />
          <ReferenceLine
            y={0}
            stroke="#8E95A0"
            strokeWidth={1.5}
            strokeDasharray="6 4"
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
            labelFormatter={(t) => formatUtcDate(new Date(Number(t)).toISOString())}
            formatter={(value, _name, item) => {
              const point = item.payload as RatePoint;
              return [
                formatRateSpd(Number(value)),
                `${point.stage === 'before' ? 'Before service' : 'After service'}, ${point.orderNumber}`,
              ];
            }}
          />
          <Line
            type="linear"
            dataKey="rateSpd"
            stroke="#D4AF6A"
            strokeWidth={2}
            strokeLinejoin="round"
            dot={{ r: 4, fill: '#D4AF6A', stroke: '#131519', strokeWidth: 2 }}
            activeDot={{ r: 6, fill: '#D4AF6A', stroke: '#131519', strokeWidth: 2 }}
            isAnimationActive={false}
          >
            <LabelList
              dataKey="rateSpd"
              content={({ x, y, value, index }) =>
                index === lastIndex ? (
                  <text
                    x={Number(x) + 8}
                    y={Number(y) + (falling ? 22 : -12)}
                    textAnchor="end"
                    fill="#F2F0EB"
                    fontSize={12}
                    fontFamily="JetBrains Mono"
                  >
                    {formatRateSpd(Number(value))}
                  </text>
                ) : null
              }
            />
          </Line>
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

import { Link } from 'react-router';
import type { BenchSchedule } from '../../domain/benchSchedule.ts';
import { formatDuration, formatUtcDate } from '../../domain/format.ts';

const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });

/** Booked hours by watchmaker and day; the fuller the day, the stronger the brass. */
export function WeekLoad({
  schedule,
  dayMinutes,
}: {
  schedule: BenchSchedule;
  dayMinutes: number;
}) {
  return (
    <table className="w-full table-fixed border-separate border-spacing-0.5 text-xs">
      <caption className="sr-only">Booked hours by watchmaker and day</caption>
      <thead>
        <tr className="text-muted">
          <th scope="col" className="w-16 sm:w-36">
            <span className="sr-only">Watchmaker</span>
          </th>
          {schedule.dateKeys.map((key) => {
            const date = new Date(`${key}T00:00:00.000Z`);
            return (
              <th key={key} scope="col" className="pb-1.5 font-normal">
                {weekday.format(date)}
                <span className="block font-mono tabular-nums">{date.getUTCDate()}</span>
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {schedule.rows.map((row) => (
          <tr key={row.watchmaker.id}>
            <th scope="row" className="truncate pr-2 text-left font-medium text-text">
              <span className="sm:hidden">{row.watchmaker.name.split(' ')[0]}</span>
              <span className="hidden sm:inline">{row.watchmaker.name}</span>
            </th>
            {row.days.map((day) => {
              const share = Math.min(1, day.bookedMinutes / dayMinutes);
              const label = `${row.watchmaker.name}, ${formatUtcDate(`${day.dateKey}T12:00:00.000Z`)}: ${
                day.bookedMinutes > 0 ? `${formatDuration(day.bookedMinutes)} booked` : 'free'
              }`;
              return (
                <td key={day.dateKey} className="p-0">
                  <Link
                    to={`/workshop/schedule?date=${day.dateKey}`}
                    aria-label={label}
                    title={label}
                    className="flex h-11 items-center justify-center rounded-[4px] bg-raised/60 font-mono text-text tabular-nums hover:outline hover:outline-brass"
                    style={
                      share > 0
                        ? { backgroundColor: `rgb(212 175 106 / ${0.12 + share * 0.38})` }
                        : undefined
                    }
                  >
                    {day.bookedMinutes > 0 &&
                      `${Math.round(day.bookedMinutes / 6) / 10}h`}
                  </Link>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

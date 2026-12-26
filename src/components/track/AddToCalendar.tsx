import { CalendarPlus } from 'lucide-react';
import { useData } from '../../data/DataContext.tsx';
import { buildTrackUrl } from '../../data/trackUrl.ts';
import { buildVisitCalendar } from '../../domain/calendar.ts';
import { canClientChange } from '../../domain/clientChanges.ts';
import type { OrderView } from '../../domain/types.ts';

/** Saves the coming visit as a calendar file. Shows nothing once the visit has passed. */
export function AddToCalendar({
  order,
  className,
}: {
  order: OrderView;
  className: string;
}) {
  const { snapshot } = useData();
  if (!canClientChange(order, new Date().toISOString())) return null;

  const save = () => {
    const text = buildVisitCalendar(
      order,
      buildTrackUrl(order.number, snapshot),
      Date.now(),
    );
    const href = URL.createObjectURL(
      new Blob([text], { type: 'text/calendar;charset=utf-8' }),
    );
    const link = document.createElement('a');
    link.href = href;
    link.download = `calibre-${order.number}.ics`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
  };

  return (
    <button type="button" onClick={save} className={className}>
      <CalendarPlus className="h-4 w-4 text-brass" aria-hidden="true" />
      Add to calendar
    </button>
  );
}

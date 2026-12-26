import { formatUtcDateTime } from './format.ts';
import type { OrderView } from './types.ts';

/** How long the handover itself takes in the calendar; the bench work is not the client's time */
const HANDOVER_MINUTES = 30;

const stamp = (ms: number) =>
  new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');

const escapeText = (text: string) =>
  text
    .replace(/[\\;,]/g, (c) => `\\${c}`)
    .replace(/\r?\n/g, '\\n');

/** RFC 5545: a line is at most 75 bytes, the rest continues after a space */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let out = '';
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) {
      out += '\r\n ';
      bytes = 1;
    }
    out += char;
    bytes += size;
  }
  return out;
}

/** Calendar file for the visit. Times are UTC, the calendar shows them in the owner's own zone. */
export function buildVisitCalendar(
  order: Pick<
    OrderView,
    'id' | 'number' | 'createdAt' | 'startsAt' | 'endsAt' | 'handoffMode' | 'watch'
  >,
  trackUrl: string,
  nowMs: number,
): string {
  const start = Date.parse(order.startsAt);
  const watch = `${order.watch.brand} ${order.watch.model}`;
  const title =
    order.handoffMode === 'studio'
      ? `Bring your ${watch} to Calibre Studio`
      : `Courier collects your ${watch}`;
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Calibre Studio//Demo project//EN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    // Same id after a move, with a higher sequence: the calendar updates the visit instead of adding a second one
    `UID:${order.id}-${Date.parse(order.createdAt)}@calibre-studio.example`,
    `SEQUENCE:${Math.floor(nowMs / 1000)}`,
    `DTSTAMP:${stamp(nowMs)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(start + HANDOVER_MINUTES * 60_000)}`,
    `SUMMARY:${escapeText(title)}`,
    `DESCRIPTION:${escapeText(
      `Order ${order.number}. Ready ${formatUtcDateTime(order.endsAt)}.\n${trackUrl}\nDemo project, not a real appointment.`,
    )}`,
    `URL:${trackUrl}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeText(title)}`,
    'TRIGGER:-PT2H',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n');
}

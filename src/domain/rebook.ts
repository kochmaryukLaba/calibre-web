import type { OrderView, ServiceSelection } from './types.ts';
import type { WatchHistory } from './watchHistory.ts';

/**
 * Router state for links inside the workshop. The owner's name and phone travel
 * neither in the address nor to pages that anyone with an order number can open.
 */
export const REBOOK_WITH_CONTACTS = { rebookContacts: true } as const;

export function wantsContacts(state: unknown): boolean {
  return (state as { rebookContacts?: unknown } | null)?.rebookContacts === true;
}

/** Booking form filled in from an earlier order: the watch and, unless other work is given, the same work. */
export function rebookPath(
  order: Pick<OrderView, 'number'>,
  work: readonly ServiceSelection[] = [],
): string {
  const params = new URLSearchParams({ again: order.number });
  if (work.length > 0) {
    params.set(
      'services',
      work.map((w) => (w.zoneId ? `${w.serviceId}:${w.zoneId}` : w.serviceId)).join(','),
    );
  }
  return `/book?${params}`;
}

/** Work whose recommended date has passed */
export function dueWork(
  history: Pick<WatchHistory, 'fullService' | 'waterTest'>,
): ServiceSelection[] {
  const work: ServiceSelection[] = [];
  if (history.fullService.state === 'due') {
    work.push({ serviceId: 'overhaul', zoneId: 'movement' });
  }
  if (history.waterTest.state === 'due') {
    work.push({ serviceId: 'pressure_test', zoneId: null });
  }
  return work;
}

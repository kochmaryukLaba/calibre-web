import { ORDER_STATUS_LABELS } from './format.ts';
import type { WorkshopPage } from './staff.ts';
import type { OrderView } from './types.ts';

export interface SearchHit {
  id: string;
  group: 'Orders' | 'Clients' | 'Go to';
  title: string;
  detail: string;
  to: string;
}

const PAGES: ReadonlyArray<Omit<SearchHit, 'group'>> = [
  { id: 'page-orders', title: 'Orders', detail: 'Board', to: '/workshop' },
  { id: 'page-schedule', title: 'Schedule', detail: 'Today', to: '/workshop/schedule' },
  { id: 'page-week', title: 'Week', detail: 'Schedule', to: '/workshop/schedule?view=week' },
  { id: 'page-overview', title: 'Overview', detail: 'Revenue and workload', to: '/workshop/overview' },
  { id: 'page-clients', title: 'Clients', detail: 'Contacts and past orders', to: '/workshop/clients' },
  { id: 'page-new', title: 'New order', detail: 'Booking', to: '/book' },
];

const MAX_ORDERS = 6;
const MAX_CLIENTS = 4;

/** Letters and digits only, so "cs1036" and "CS-1036" or two phone styles match. */
function squash(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function matcher(query: string): (fields: ReadonlyArray<string>) => boolean {
  const words = query.split(/\s+/).map(squash).filter(Boolean);
  const whole = squash(query);
  return (fields) => {
    const values = fields.map(squash);
    return (
      values.some((v) => v.includes(whole)) ||
      words.every((word) => values.some((v) => v.includes(word)))
    );
  };
}

/** Open orders before closed ones, then the newest start first. */
function byRelevance(a: OrderView, b: OrderView): number {
  const closed = (o: OrderView) =>
    o.status === 'delivered' || o.status === 'cancelled' ? 1 : 0;
  return closed(a) - closed(b) || Date.parse(b.startsAt) - Date.parse(a.startsAt);
}

/** Finds orders, clients and pages. Every typed word must match. */
export function quickSearch(
  orders: readonly OrderView[],
  query: string,
  canOpen: (page: WorkshopPage) => boolean = () => true,
): SearchHit[] {
  const pages = PAGES.filter((p) =>
    p.id === 'page-overview'
      ? canOpen('overview')
      : (p.id !== 'page-clients' && p.id !== 'page-new') || canOpen('clients'),
  );
  if (squash(query) === '') return pages.map((p) => ({ ...p, group: 'Go to' }));
  const matches = matcher(query);

  const orderHits = orders
    .filter((o) =>
      matches([
        o.number,
        o.client.name,
        o.client.phone,
        `${o.watch.brand} ${o.watch.model}`,
        o.watch.reference,
        o.watch.serial,
        o.watchmaker.name,
        ORDER_STATUS_LABELS[o.status],
      ]),
    )
    .sort(byRelevance)
    .slice(0, MAX_ORDERS)
    .map(
      (o): SearchHit => ({
        id: `order-${o.id}`,
        group: 'Orders',
        title: `${o.number} · ${o.watch.brand} ${o.watch.model}`,
        detail: `${o.client.name}, ${ORDER_STATUS_LABELS[o.status]}`,
        to: `/workshop?order=${encodeURIComponent(o.id)}`,
      }),
    );

  const clients = new Map(orders.map((o) => [o.client.id, o.client]));
  const clientHits = [...clients.values()]
    .filter((c) => canOpen('clients') && matches([c.name, c.phone]))
    .slice(0, MAX_CLIENTS)
    .map(
      (c): SearchHit => ({
        id: `client-${c.id}`,
        group: 'Clients',
        title: c.name,
        detail: c.phone,
        to: `/workshop/clients?client=${encodeURIComponent(c.id)}`,
      }),
    );

  const pageHits = pages.filter((p) => matches([p.title])).map(
    (p): SearchHit => ({ ...p, group: 'Go to' }),
  );
  return [...orderHits, ...clientHits, ...pageHits];
}

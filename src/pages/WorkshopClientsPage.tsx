import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ChevronDown, ChevronRight, Download, Search } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import { buildClientsCsv, triggerCsvDownload } from '../domain/csvExport.ts';
import { formatCurrency, formatUtcDate } from '../domain/format.ts';
import { REBOOK_WITH_CONTACTS, rebookPath } from '../domain/rebook.ts';
import type { OrderView } from '../domain/types.ts';
import { Panel } from '../components/ui/Panel.tsx';
import { Button } from '../components/ui/Button.tsx';
import { StatusBadge } from '../components/ui/StatusBadge.tsx';

function ClientOrders({ orders }: { orders: OrderView[] }) {
  return (
    <div className="space-y-2">
      {orders.map((ord) => (
        <div
          key={ord.id}
          className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-line bg-surface px-3.5 py-2.5 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono font-semibold text-brass tabular-nums">
              {ord.number}
            </span>
            <StatusBadge status={ord.status} />
            <span className="text-text font-medium">
              {ord.watch.brand} {ord.watch.model}
            </span>
            <span className="font-mono text-muted tabular-nums">
              {formatUtcDate(ord.startsAt)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4">
            <span className="font-mono text-text tabular-nums">
              {formatCurrency(ord.total)}
            </span>
            {(ord.status === 'delivered' || ord.status === 'cancelled') && (
              <Link
                to={rebookPath(ord)}
                state={REBOOK_WITH_CONTACTS}
                className="py-3 font-medium text-muted hover:text-brass lg:py-0"
              >
                Book again
              </Link>
            )}
            <Link
              to={`/passport/${ord.id}`}
              className="py-3 font-medium text-muted hover:text-brass lg:py-0"
            >
              Passport
            </Link>
            <Link
              to={`/workshop?order=${ord.id}`}
              className="py-3 font-medium text-brass hover:underline lg:py-0"
            >
              Open order
            </Link>
          </div>
        </div>
      ))}
    </div>
  );
}

const CLIENTS_STEP = 25;

export function WorkshopClientsPage() {
  const { snapshot, orders, loading, error } = useData();
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(CLIENTS_STEP);
  const [searchParams, setSearchParams] = useSearchParams();
  const expandedClientId = searchParams.get('client');
  const setExpandedClientId = (id: string | null) =>
    setSearchParams(id ? { client: id } : {}, { replace: true });

  // A link from the search may point at a client further down
  const ready = snapshot !== null;
  useEffect(() => {
    if (!ready || !expandedClientId) return;
    // The next frame, after the layout has scrolled a new page to the top
    const frame = requestAnimationFrame(() => {
      for (const el of document.querySelectorAll(
        `[data-client="${CSS.escape(expandedClientId)}"]`,
      )) {
        if (el.getClientRects().length > 0) el.scrollIntoView({ block: 'nearest' });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, expandedClientId]);

  const rows = useMemo(() => {
    if (!snapshot) return [];
    const q = query.trim().toLowerCase();

    return snapshot.clients
      .map((client) => {
        const watches = snapshot.watches.filter(
          (w) => w.clientId === client.id,
        );
        const clientOrders = orders.filter((o) => o.clientId === client.id);
        const totalSpend = clientOrders
          .filter((o) => o.status !== 'cancelled')
          .reduce((sum, o) => sum + o.total, 0);

        return { client, watches, clientOrders, totalSpend };
      })
      .filter(({ client, watches }) => {
        if (!q) return true;
        if (
          client.name.toLowerCase().includes(q) ||
          client.phone.toLowerCase().includes(q)
        ) {
          return true;
        }
        return watches.some(
          (w) =>
            w.brand.toLowerCase().includes(q) ||
            w.model.toLowerCase().includes(q) ||
            w.reference.toLowerCase().includes(q),
        );
      })
      .sort((a, b) => {
        // Orders come newest first, so the first one is the latest booking
        const latest = (row: typeof a) => Date.parse(row.clientOrders[0]?.createdAt ?? '') || 0;
        return latest(b) - latest(a) || a.client.name.localeCompare(b.client.name);
      });
  }, [snapshot, orders, query]);

  if (loading || !snapshot) {
    return <div className="py-12 text-sm text-muted">Loading clients…</div>;
  }

  if (error) {
    return (
      <Panel className="p-6 border-status-cancelled/40">
        <p className="text-sm text-status-cancelled">{error}</p>
      </Panel>
    );
  }

  // A client opened from a link is always in the visible part
  const opened = rows.findIndex((r) => r.client.id === expandedClientId);
  const visible = rows.slice(0, Math.max(limit, opened + 1));

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-semibold text-text">
            Clients ({rows.length})
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            Open a client to see every order.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(CLIENTS_STEP);
              }}
              placeholder="Search name, phone, brand, ref…"
              aria-label="Search clients"
              className="w-full rounded-[6px] border border-line bg-raised pl-8 pr-3 py-3 lg:py-2 text-xs text-text placeholder:text-muted"
            />
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              triggerCsvDownload(
                'calibre-studio-clients.csv',
                buildClientsCsv(
                  rows.map((r) => ({
                    client: r.client,
                    watches: r.watches,
                    orderCount: r.clientOrders.length,
                    totalSpend: r.totalSpend,
                  })),
                ),
              )
            }
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </Button>
        </div>
      </div>

      {rows.length === 0 ? (
        <Panel className="p-8 text-center text-sm text-muted">
          No clients match &ldquo;{query}&rdquo;.
        </Panel>
      ) : (
        <>
        <ul className="space-y-2.5 md:hidden">
          {visible.map(({ client, watches, clientOrders, totalSpend }) => {
            const expanded = expandedClientId === client.id;
            return (
              <li key={client.id} data-client={client.id} className="scroll-mt-28">
                <Panel className="p-4">
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() =>
                      setExpandedClientId(expanded ? null : client.id)
                    }
                    className="flex w-full cursor-pointer items-start justify-between gap-3 text-left"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-text">
                        {client.name}
                      </span>
                      <span className="mt-0.5 block font-mono text-xs text-muted tabular-nums">
                        {client.phone}
                      </span>
                      <span className="mt-1.5 block text-xs text-muted">
                        {watches.map((w) => `${w.brand} ${w.model}`).join(', ')}
                      </span>
                    </span>
                    <span className="shrink-0 text-right font-mono text-xs tabular-nums">
                      <span className="block text-sm text-brass">
                        {formatCurrency(totalSpend)}
                      </span>
                      <span className="mt-0.5 block text-muted">
                        {clientOrders.length}{' '}
                        {clientOrders.length === 1 ? 'order' : 'orders'}
                      </span>
                    </span>
                  </button>
                  {expanded && (
                    <div className="mt-3 border-t border-line pt-3">
                      <ClientOrders orders={clientOrders} />
                    </div>
                  )}
                </Panel>
              </li>
            );
          })}
        </ul>
        <Panel className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-raised/60 text-xs uppercase tracking-wider text-muted">
              <tr>
                <th className="w-8 px-3 py-3" />
                <th className="px-4 py-3 font-medium">Client</th>
                <th className="px-4 py-3 font-medium">Phone</th>
                <th className="px-4 py-3 font-medium">Timepieces</th>
                <th className="px-4 py-3 font-medium text-right">Orders</th>
                <th className="px-4 py-3 font-medium text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visible.map(({ client, watches, clientOrders, totalSpend }) => {
                const expanded = expandedClientId === client.id;
                return (
                  <Fragment key={client.id}>
                    <tr
                      data-client={client.id}
                      onClick={() =>
                        setExpandedClientId(expanded ? null : client.id)
                      }
                      className="cursor-pointer transition-colors hover:bg-raised/45"
                    >
                      <td className="px-3 py-3 text-muted">
                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-label={`Orders of ${client.name}`}
                          className="block cursor-pointer rounded"
                        >
                          {expanded ? (
                            <ChevronDown className="h-4 w-4 text-brass" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </td>
                      <td className="px-4 py-3 font-medium text-text whitespace-nowrap">
                        {client.name}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-muted whitespace-nowrap tabular-nums">
                        {client.phone}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">
                        {watches
                          .map(
                            (w) =>
                              `${w.brand} ${w.model}${w.reference ? ` (${w.reference})` : ''}`,
                          )
                          .join(', ')}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-text tabular-nums">
                        {clientOrders.length}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-brass tabular-nums">
                        {formatCurrency(totalSpend)}
                      </td>
                    </tr>

                    {expanded && (
                      <tr className="bg-bg/70">
                        <td colSpan={6} className="px-6 py-4">
                          <div className="text-[11px] font-medium uppercase tracking-wider text-muted mb-2">
                            Orders ({clientOrders.length})
                          </div>
                          <ClientOrders orders={clientOrders} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </Panel>
        {visible.length < rows.length && (
          <div className="text-center">
            <Button size="sm" onClick={() => setLimit(visible.length + CLIENTS_STEP)}>
              Show {Math.min(CLIENTS_STEP, rows.length - visible.length)} more
            </Button>
          </div>
        )}
        </>
      )}
    </div>
  );
}

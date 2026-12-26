import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ChevronDown, ChevronRight, Download, Search } from 'lucide-react';
import { useData } from '../data/DataContext.tsx';
import { buildClientsCsv, triggerCsvDownload } from '../domain/csvExport.ts';
import { formatCurrency, formatUtcDate } from '../domain/format.ts';
import { Panel } from '../components/ui/Panel.tsx';
import { Button } from '../components/ui/Button.tsx';
import { StatusBadge } from '../components/ui/StatusBadge.tsx';

export function WorkshopClientsPage() {
  const { snapshot, orders, loading, error } = useData();
  const [query, setQuery] = useState('');
  const [expandedClientId, setExpandedClientId] = useState<string | null>(null);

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

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-semibold text-text">
            Clients ({rows.length})
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            Search by client name, phone, watch brand, or reference. Click any
            row to expand order history.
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
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, phone, brand, ref…"
              aria-label="Search clients"
              className="w-full rounded-[6px] border border-line bg-raised pl-8 pr-3 py-2 text-xs text-text placeholder:text-muted"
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
        <Panel className="overflow-x-auto">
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
              {rows.map(({ client, watches, clientOrders, totalSpend }) => {
                const expanded = expandedClientId === client.id;
                return (
                  <Fragment key={client.id}>
                    <tr
                      onClick={() =>
                        setExpandedClientId(expanded ? null : client.id)
                      }
                      className="cursor-pointer transition-colors hover:bg-raised/45"
                    >
                      <td className="px-3 py-3 text-muted">
                        {expanded ? (
                          <ChevronDown className="h-4 w-4 text-brass" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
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
                            Service History ({clientOrders.length})
                          </div>
                          <div className="space-y-2">
                            {clientOrders.map((ord) => (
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

                                <div className="flex items-center gap-4">
                                  <span className="font-mono text-text tabular-nums">
                                    {formatCurrency(ord.total)}
                                  </span>
                                  <Link
                                    to={`/passport/${ord.id}`}
                                    className="font-medium text-muted hover:text-brass"
                                  >
                                    Passport
                                  </Link>
                                  <Link
                                    to={`/workshop?order=${ord.id}`}
                                    className="font-medium text-brass hover:underline"
                                  >
                                    Open order
                                  </Link>
                                </div>
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </Panel>
      )}
    </div>
  );
}

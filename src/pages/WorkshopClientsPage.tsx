import { useData } from '../data/DataContext.tsx';
import { formatCurrency } from '../domain/format.ts';
import { Panel } from '../components/ui/Panel.tsx';

export function WorkshopClientsPage() {
  const { snapshot, orders, loading, error } = useData();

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
      <div>
        <span className="font-mono text-xs uppercase tracking-wider text-brass">
          Stage 4 Placeholder · Live Client Directory
        </span>
        <h1 className="mt-1 font-display text-3xl font-semibold text-text">
          Clients ({snapshot.clients.length})
        </h1>
      </div>

      <Panel className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-raised/60 text-xs uppercase tracking-wider text-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-4 py-3 font-medium">Phone</th>
              <th className="px-4 py-3 font-medium">Timepieces</th>
              <th className="px-4 py-3 font-medium text-right">Orders</th>
              <th className="px-4 py-3 font-medium text-right">Total Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {snapshot.clients.map((client) => {
              const clientWatches = snapshot.watches.filter(
                (w) => w.clientId === client.id,
              );
              const clientOrders = orders.filter(
                (o) => o.clientId === client.id && o.status !== 'cancelled',
              );
              const totalSpend = clientOrders.reduce(
                (sum, o) => sum + o.total,
                0,
              );

              return (
                <tr key={client.id} className="hover:bg-raised/40">
                  <td className="px-4 py-3 font-medium text-text whitespace-nowrap">
                    {client.name}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-muted whitespace-nowrap tabular-nums">
                    {client.phone}
                  </td>
                  <td className="px-4 py-3 text-xs text-muted">
                    {clientWatches
                      .map((w) => `${w.brand} ${w.model}`)
                      .join(', ')}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-text tabular-nums">
                    {clientOrders.length}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-brass tabular-nums">
                    {formatCurrency(totalSpend)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { CATALOG } from './catalog.ts';
import type { DataSource } from './DataSource.ts';
import { LocalSource } from './LocalSource.ts';
import { buildOrderViews } from '../domain/orderView.ts';
import { calculateWorkshopKpi, type WorkshopKpi } from '../domain/kpi.ts';
import type {
  Catalog,
  DataSnapshot,
  OrderView,
} from '../domain/types.ts';

interface DataContextValue {
  source: DataSource;
  catalog: Catalog;
  snapshot: DataSnapshot | null;
  orders: OrderView[];
  kpi: WorkshopKpi | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  resetDemo: () => Promise<void>;
}

const DataContext = createContext<DataContextValue | null>(null);

export function DataProvider({
  children,
  source: providedSource,
}: {
  children: ReactNode;
  source?: DataSource;
}) {
  const [source] = useState<DataSource>(() => providedSource ?? new LocalSource());
  const [snapshot, setSnapshot] = useState<DataSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    try {
      const next = await source.getSnapshot();
      setSnapshot(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load demo data.');
    } finally {
      setLoading(false);
    }
  }, [source]);

  useEffect(() => {
    let active = true;

    const sync = () => {
      source
        .getSnapshot()
        .then((next) => {
          if (!active) return;
          setSnapshot(next);
          setError(null);
          setLoading(false);
        })
        .catch((err: unknown) => {
          if (!active) return;
          setError(
            err instanceof Error ? err.message : 'Failed to load demo data.',
          );
          setLoading(false);
        });
    };

    sync();
    const unsubscribe = source.subscribe(sync);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [source]);

  const resetDemo = useCallback(async () => {
    setLoading(true);
    try {
      const fresh = await source.resetDemo();
      setSnapshot(fresh);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset demo.');
    } finally {
      setLoading(false);
    }
  }, [source]);

  const orders = useMemo(
    () => (snapshot ? buildOrderViews(snapshot, CATALOG) : []),
    [snapshot],
  );

  const kpi = useMemo(
    () =>
      snapshot
        ? calculateWorkshopKpi(CATALOG, snapshot.bookings, new Date().toISOString())
        : null,
    [snapshot],
  );

  const value = useMemo<DataContextValue>(
    () => ({
      source,
      catalog: CATALOG,
      snapshot,
      orders,
      kpi,
      loading,
      error,
      refresh: loadSnapshot,
      resetDemo,
    }),
    [source, snapshot, orders, kpi, loading, error, loadSnapshot, resetDemo],
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useData(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) {
    throw new Error('useData must be used inside DataProvider');
  }
  return ctx;
}

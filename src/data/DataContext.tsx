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
import { createBootDataSource } from './createDataSource.ts';
import type { SupabaseSource } from './SupabaseSource.ts';
import { buildOrderViews } from '../domain/orderView.ts';
import { calculateWorkshopKpi, type WorkshopKpi } from '../domain/kpi.ts';
import type { Catalog, DataSnapshot, OrderView } from '../domain/types.ts';

interface DataContextValue {
  source: DataSource;
  catalog: Catalog;
  snapshot: DataSnapshot | null;
  orders: OrderView[];
  kpi: WorkshopKpi | null;
  loading: boolean;
  /** The shared session is still being looked for */
  connecting: boolean;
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
  const [local] = useState<DataSource>(() => providedSource ?? new LocalSource());
  const [source, setSource] = useState<DataSource>(local);
  const [snapshot, setSnapshot] = useState<DataSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [connecting, setConnecting] = useState(
    () =>
      !providedSource &&
      Boolean(import.meta.env.VITE_SUPABASE_URL?.trim()) &&
      Boolean(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()),
  );

  // Boot-time cloud auto-detection with 4s fallback to LocalSource
  useEffect(() => {
    if (providedSource) return;
    const hasCloudEnv =
      Boolean(import.meta.env.VITE_SUPABASE_URL?.trim()) &&
      Boolean(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim());
    if (!hasCloudEnv) return;

    // ?demo=CODE opens the same session on another device
    const url = new URL(window.location.href);
    const pairCode = url.searchParams.get('demo');

    // Whatever the visitor saved while the cloud was connecting must stay on the screen
    let changedLocally = false;
    const stopWatching = local.subscribe(() => {
      changedLocally = true;
    });

    let active = true;
    void createBootDataSource(pairCode).then((resolved) => {
      stopWatching();
      if (resolved.mode !== 'cloud') {
        if (active) setConnecting(false);
        return;
      }
      if (!active || (changedLocally && !pairCode)) {
        if (active) setConnecting(false);
        (resolved as SupabaseSource).dispose();
        return;
      }
      if (pairCode) {
        url.searchParams.delete('demo');
        window.history.replaceState(window.history.state, '', url);
      }
      setSource(resolved);
    });
    return () => {
      active = false;
      stopWatching();
    };
  }, [providedSource, local]);

  const loadSnapshot = useCallback(async () => {
    try {
      const next = await source.getSnapshot();
      setSnapshot(next);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load demo data.',
      );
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
          if (source.mode === 'cloud') setConnecting(false);
          setError(null);
          setLoading(false);
        })
        .catch((err: unknown) => {
          if (!active) return;
          setError(
            err instanceof Error ? err.message : 'Failed to load demo data.',
          );
          setLoading(false);
          setConnecting(false);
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
        ? calculateWorkshopKpi(
            CATALOG,
            snapshot.bookings,
            new Date().toISOString(),
          )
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
      connecting,
      error,
      refresh: loadSnapshot,
      resetDemo,
    }),
    [source, snapshot, orders, kpi, loading, connecting, error, loadSnapshot, resetDemo],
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

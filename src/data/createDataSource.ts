import type { DataSource } from './DataSource.ts';
import { LocalSource } from './LocalSource.ts';
import { SupabaseSource } from './SupabaseSource.ts';

/**
 * Boot-time DataSource selection (docs/03-data.md):
 * - Uses SupabaseSource when VITE_SUPABASE_URL & VITE_SUPABASE_PUBLISHABLE_KEY are set
 *   and Supabase responds within 4 seconds.
 * - Automatically falls back to LocalSource ("Local demo") if env vars are absent or cloud is unreachable.
 */
export async function createBootDataSource(
  pairCode: string | null = null,
): Promise<DataSource> {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim();
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!url || !key) {
    return new LocalSource();
  }

  try {
    return await SupabaseSource.connect(url, key, 4000, pairCode);
  } catch {
    return new LocalSource();
  }
}

/** Calls a database function through PostgREST. */
export function createRpc(baseUrl: string, apiKey: string) {
  return async <T>(name: string, args: Record<string, unknown>): Promise<T> => {
    const response = await fetch(`${baseUrl}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: apiKey },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new Error(`${name} failed with ${response.status}: ${await response.text()}`);
    }
    const text = await response.text();
    return (text ? JSON.parse(text) : null) as T;
  };
}

/** Supabase passes keys to functions as a JSON dictionary. */
export function readKey(variable: 'SUPABASE_PUBLISHABLE_KEYS' | 'SUPABASE_SECRET_KEYS'): string {
  const keys = JSON.parse(Deno.env.get(variable) ?? '{}') as Record<string, string>;
  if (!keys.default) throw new Error(`${variable} has no default key`);
  return keys.default;
}

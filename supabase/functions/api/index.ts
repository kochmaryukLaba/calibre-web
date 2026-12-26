import { createGateway, type ApiResult } from '../_shared/gateway.ts';
import { createRpc, readKey } from '../_shared/rpc.ts';

// The publishable key is enough: the database checks the caller's own API key
const rpc = createRpc(Deno.env.get('SUPABASE_URL') ?? '', readKey('SUPABASE_PUBLISHABLE_KEYS'));

Deno.serve(
  createGateway((key, operation, args) =>
    rpc<ApiResult>('api_call', { p_key: key, p_operation: operation, p_args: args }),
  ),
);

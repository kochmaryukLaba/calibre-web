import { createRpc, readKey } from '../_shared/rpc.ts';
import { dispatch, type Delivery } from '../_shared/webhooks.ts';

const secretKey = readKey('SUPABASE_SECRET_KEYS');
const rpc = createRpc(Deno.env.get('SUPABASE_URL') ?? '', secretKey);
const allowedHosts = (Deno.env.get('WEBHOOK_ALLOWED_HOSTS') ?? '').split(',').map((h) => h.trim()).filter(Boolean);

async function digest(value: string): Promise<string> {
  return String(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
}

// Called by pg_cron once a minute, never by a browser
Deno.serve(async (request) => {
  // Digests are compared so the time taken says nothing about the key
  if ((await digest(request.headers.get('apikey') ?? '')) !== (await digest(secretKey))) {
    return new Response(null, { status: 401 });
  }
  const summary = await dispatch({
    claim: () => rpc<Delivery[]>('claim_webhook_deliveries', { p_limit: 20 }),
    finish: (delivery, delivered, result) =>
      rpc<void>('finish_webhook_delivery', {
        p_delivery_id: delivery.delivery_id,
        p_attempt: delivery.attempt,
        p_delivered: delivered,
        p_result: result,
      }),
    allowedHosts,
  });
  return Response.json(summary);
});

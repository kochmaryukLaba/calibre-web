// The whole backend on this computer: Postgres in the process, real migrations, the same gateway
// that runs in the cloud. Data lives until you stop it.
import { createServer } from 'node:http';
import { createGateway, type ApiResult } from '../supabase/functions/_shared/gateway.ts';
import { createDatabase } from '../supabase/testing/database.ts';

const PORT = Number(process.env.PORT ?? 8787);
const VISITOR = '11111111-1111-4111-8111-111111111111';

const { query } = await createDatabase();
const [demo] = await query<{ id: string }>('authenticated', VISITOR, 'SELECT id FROM public.start_demo()');
await query('authenticated', VISITOR, 'SELECT public.sign_in_staff($1, $2)', [demo.id, 'owner']);
const [{ created }] = await query<{ created: { key: string } }>(
  'authenticated',
  VISITOR,
  `SELECT public.create_api_key($1, 'Local', 'write') AS created`,
  [demo.id],
);

const handle = createGateway(async (key, operation, args) => {
  const [row] = await query<{ result: ApiResult }>(
    'anon',
    null,
    'SELECT public.api_call($1, $2, $3::jsonb) AS result',
    [key, operation, JSON.stringify(args)],
  );
  return row.result;
});

createServer((req, res) => {
  void (async () => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const response = await handle(
      new Request(new URL(req.url ?? '/', `http://localhost:${PORT}`), {
        method: req.method,
        headers: Object.entries(req.headers).map(([name, value]): [string, string] => [name, String(value)]),
        body: chunks.length > 0 ? Buffer.concat(chunks) : undefined,
      }),
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(await response.text());
  })().catch(() => {
    res.writeHead(400).end();
  });
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Calibre Studio API on http://localhost:${PORT} (description: /openapi.json)\n`);
  console.log(`curl http://localhost:${PORT}/v1/orders/CS-1035 -H "Authorization: Bearer ${created.key}"`);
});

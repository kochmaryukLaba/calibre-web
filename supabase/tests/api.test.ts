import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGateway, ROUTES, type ApiResult } from '../functions/_shared/gateway.ts';
import { openapi } from '../functions/_shared/openapi.ts';
import { createDatabase, type TestDatabase } from '../testing/database.ts';

const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const BASE = 'https://demo.supabase.co/functions/v1/api';

const order = {
  watch_class: 'chronograph',
  watchmaker_id: 'henrik',
  starts_at: '2031-05-05T14:00:00Z',
  client_name: 'Nora Lane',
  client_phone: '+1 (212) 555-0107',
  watch_brand: 'Aldermoor',
  watch_model: 'Orbit',
  items: [{ service_id: 'overhaul', zone_id: 'movement' }, { service_id: 'pressure_test' }, { service_id: 'ultrasonic' }],
};

describe('Public API: HTTP gateway on a real database', () => {
  let pg: TestDatabase;
  let demoId: string;
  let writeKey: string;
  let readKey: string;
  let handle: (request: Request) => Promise<Response>;

  const createKey = async (user: string, demo: string, scope: string) =>
    (await pg.query<{ k: { id: string; key: string } }>('authenticated', user,
      'SELECT public.create_api_key($1, $2, $3) AS k', [demo, `${scope} key`, scope]))[0].k;

  const send = async (method: string, path: string, options: { key?: string | null; body?: unknown; headers?: HeadersInit } = {}) => {
    const headers = new Headers(options.headers);
    const key = options.key === undefined ? writeKey : options.key;
    if (key) headers.set('Authorization', `Bearer ${key}`);
    if (options.body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    const response = await handle(new Request(`${BASE}${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : typeof options.body === 'string' ? options.body : JSON.stringify(options.body),
    }));
    const text = await response.text();
    return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
  };
  const clearLimits = () => pg.db.query('DELETE FROM private.api_usage');

  beforeAll(async () => {
    pg = await createDatabase();
    demoId = (await pg.query<{ id: string }>('authenticated', OWNER, 'SELECT id FROM public.start_demo()'))[0].id;
    await pg.query('authenticated', OWNER, 'SELECT public.sign_in_staff($1, $2)', [demoId, 'owner']);
    writeKey = (await createKey(OWNER, demoId, 'write')).key;
    readKey = (await createKey(OWNER, demoId, 'read')).key;
    handle = createGateway(async (key, operation, args) =>
      (await pg.query<{ r: ApiResult }>('anon', null, 'SELECT public.api_call($1, $2, $3::jsonb) AS r',
        [key, operation, JSON.stringify(args)]))[0].r, () => undefined);
  }, 60_000);
  afterAll(() => pg.close());

  it('takes an order from quote to delivery', async () => {
    await clearLimits();
    const quote = await send('POST', '/v1/quotes', { body: { watch_class: order.watch_class, items: order.items } });
    expect(quote.body).toMatchObject({ total: 830, minutes: 455 });

    const slots = await send('GET', `/v1/slots?date=2031-05-05&minutes=${quote.body.minutes}&watchmaker_id=henrik`);
    expect(slots.body.data).toHaveLength(8);

    const headers = { 'Idempotency-Key': 'order-0001' };
    const created = await send('POST', '/v1/orders', { body: order, headers });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ status: 'received', total: 830, watchmaker_id: 'henrik' });
    expect(new Date(created.body.ends_at).toISOString()).toBe('2031-05-06T12:35:00.000Z');

    const retried = await send('POST', '/v1/orders', { body: order, headers });
    expect(retried.status).toBe(200);
    expect(retried.headers.get('Idempotency-Replayed')).toBe('true');
    expect(retried.body.number).toBe(created.body.number);

    const path = `/v1/orders/${created.body.number}`;
    const patched = await send('PATCH', path, { body: { status: 'delivered', discount_pct: 10 } });
    expect(patched.body).toMatchObject({ status: 'delivered', total: 747 });
    expect((await send('GET', path)).body).toEqual(patched.body);

    const events = (await send('GET', `${path}/events`)).body.data;
    expect(events.map((e: { type: string; actor: string }) => `${e.type} ${e.actor}`))
      .toEqual(['order.created api', 'order.updated api', 'order.status_changed api']);
    const rest = (await send('GET', `/v1/events?after=${events[0].id}`)).body.data;
    expect(rest.map((e: { id: number }) => e.id)).toEqual([events[1].id, events[2].id]);
    expect((await send('GET', '/v1/report')).body.revenue_30d).toBeGreaterThanOrEqual(747);
  });

  it('refuses a double booking and a reused key with 409', async () => {
    await clearLimits();
    const taken = await send('POST', '/v1/orders', { body: order, headers: { 'Idempotency-Key': 'order-0002' } });
    expect(taken).toMatchObject({ status: 409, body: { code: 'slot_taken' } });
    expect(taken.headers.get('Content-Type')).toBe('application/problem+json');
    const reused = await send('POST', '/v1/orders', {
      body: { ...order, notes: 'changed' }, headers: { 'Idempotency-Key': 'order-0001' },
    });
    expect(reused).toMatchObject({ status: 409, body: { code: 'idempotency_conflict' } });
  });

  it('never takes a price from the caller', async () => {
    await clearLimits();
    const headers = { 'Idempotency-Key': 'order-0003' };
    for (const body of [{ ...order, total: 1 }, { ...order, items: [{ ...order.items[0], price: 1 }] }]) {
      expect(await send('POST', '/v1/orders', { body, headers })).toMatchObject({ status: 422, body: { code: 'validation' } });
    }
  });

  it('pages through all orders without gaps or repeats', async () => {
    await clearLimits();
    const walk = async (limit: number) => {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const page: { data: { number: string }[]; next_cursor: string | null } = (await send('GET', `/v1/orders?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)).body;
        expect(page.data.length).toBeLessThanOrEqual(limit);
        seen.push(...page.data.map((o) => o.number));
        cursor = page.next_cursor;
      } while (cursor);
      return seen;
    };
    const seen = await walk(17);
    expect(seen).toEqual(await walk(100));
    expect(new Set(seen).size).toBe(seen.length);
    const total = await pg.db.query<{ n: number }>('SELECT count(*)::integer AS n FROM public.bookings WHERE demo_id = $1', [demoId]);
    expect(seen.length).toBe(total.rows[0].n);
    expect((await send('GET', '/v1/orders?status=delivered')).body.data
      .every((o: { status: string }) => o.status === 'delivered')).toBe(true);
  });

  it('answers bad input with a problem, never with a server error', async () => {
    await clearLimits();
    const cases: [string, string, Parameters<typeof send>[2], number][] = [
      ['GET', '/v1/orders/CS-9999', {}, 404],
      ['GET', '/v1/orders/%27%3B--', {}, 404],
      ['GET', '/v1/orders/%', {}, 404],
      ['GET', '/v1/nowhere', {}, 404],
      ['PATCH', '/v1/orders', { body: {} }, 405],
      ['GET', '/v1/orders?limit=1000', {}, 422],
      ['GET', '/v1/orders?limit=ten', {}, 422],
      ['GET', '/v1/orders?cursor=broken', {}, 422],
      ['GET', '/v1/slots?date=2031-99-99&minutes=60', {}, 422],
      ['GET', '/v1/slots', {}, 422],
      ['PATCH', '/v1/orders/CS-1035', { body: {} }, 422],
      ['PATCH', '/v1/orders/CS-1035', { body: { status: 'sold' } }, 422],
      ['PATCH', '/v1/orders/CS-1035', { body: { discount_pct: 90 } }, 422],
      ['PATCH', '/v1/orders/CS-1035', { body: { discount_pct: 'lots' } }, 422],
      ['POST', '/v1/quotes', { body: { watch_class: 'dress', items: [1] } }, 422],
      ['POST', '/v1/quotes', { body: '{' }, 400],
      ['POST', '/v1/quotes', { body: '[]' }, 400],
      ['POST', '/v1/quotes', { body: 'x', headers: { 'Content-Type': 'text/plain' } }, 415],
      ['POST', '/v1/quotes', { body: { filler: 'x'.repeat(40_000) } }, 413],
      ['POST', '/v1/orders', { body: order }, 400],
      ['POST', '/v1/orders', { body: { ...order, starts_at: 'soon' }, headers: { 'Idempotency-Key': 'order-0004' } }, 422],
    ];
    for (const [method, path, options, status] of cases) {
      const answer = await send(method, path, options);
      expect({ method, path, status: answer.status }).toEqual({ method, path, status });
      expect(answer.body).toMatchObject({ status, request_id: answer.headers.get('X-Request-Id') });
    }
  });

  it('checks the key, its scope and its session', async () => {
    await clearLimits();
    expect((await send('GET', '/v1/orders', { key: null })).status).toBe(401);
    expect((await send('GET', '/v1/orders', { key: 'clb_guess' })).status).toBe(401);
    expect((await send('GET', '/v1/orders', { key: readKey })).status).toBe(200);
    expect((await send('PATCH', '/v1/orders/CS-1035', { key: readKey, body: { notes: 'x' } })).status).toBe(403);

    const other = (await pg.query<{ id: string }>('authenticated', OTHER, 'SELECT id FROM public.start_demo()'))[0].id;
    await pg.query('authenticated', OTHER, 'SELECT public.sign_in_staff($1, $2)', [other, 'owner']);
    await expect(createKey(OTHER, demoId, 'write')).rejects.toThrow(/not_found/);
    const foreign = await createKey(OTHER, other, 'write');
    const mine = (await send('GET', '/v1/orders?limit=100')).body.data.map((o: { number: string }) => o.number);
    const theirs = (await send('GET', '/v1/orders?limit=100', { key: foreign.key })).body.data;
    // Booked by the owner in the tests above, so nobody else may see it
    expect(mine).toContain('CS-1041');
    expect(theirs.map((o: { number: string }) => o.number)).not.toContain('CS-1041');

    await expect(pg.query('authenticated', OWNER, 'SELECT public.revoke_api_key($1)', [foreign.id])).rejects.toThrow(/not_found/);
    await pg.query('authenticated', OTHER, 'SELECT public.revoke_api_key($1)', [foreign.id]);
    expect((await send('GET', '/v1/orders', { key: foreign.key })).status).toBe(401);
  });

  it('stores only a hash of the key', async () => {
    const { rows } = await pg.db.query<{ row: string }>('SELECT k::text AS row FROM private.api_keys k');
    expect(rows.some((r) => r.row.includes(writeKey))).toBe(false);
    await expect(pg.query('authenticated', OWNER, 'SELECT * FROM private.api_keys')).rejects.toThrow(/permission denied/);
  });

  it('limits a key to 60 requests a minute and counts refused ones', async () => {
    await clearLimits();
    await pg.db.query(`INSERT INTO private.api_usage (key_id, minute, hits)
      SELECT id, m, 58 FROM private.api_keys, unnest(ARRAY[date_trunc('minute', now()), date_trunc('minute', now()) + interval '1 minute']) m
      WHERE scope = 'write' AND revoked_at IS NULL`);
    expect((await send('GET', '/v1/orders/CS-9999')).headers.get('X-RateLimit-Remaining')).toBe('1');
    expect((await send('GET', '/v1/catalog')).headers.get('X-RateLimit-Remaining')).toBe('0');
    const refused = await send('GET', '/v1/catalog');
    expect(refused).toMatchObject({ status: 429, body: { code: 'rate_limited' } });
    expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect((await send('GET', '/v1/catalog', { key: readKey })).status).toBe(200);
  });

  it('hides internal errors from the caller', async () => {
    const logged: string[] = [];
    const broken = createGateway(() => Promise.reject(new Error('password=secret')), (m) => logged.push(m));
    const response = await broken(new Request(`${BASE}/v1/orders`, { headers: { Authorization: 'Bearer clb_x' } }));
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('secret');
    expect(logged[0]).toContain(response.headers.get('X-Request-Id'));
  });

  it('describes exactly the routes it serves', async () => {
    const described = Object.entries(openapi.paths).flatMap(([path, methods]) =>
      Object.keys(methods).map((method) => `${method.toUpperCase()} ${path}`));
    expect(described.sort()).toEqual(ROUTES.map((r) => `${r.method} ${r.path}`).sort());
    expect((await send('GET', '/openapi.json', { key: null })).body).toEqual(JSON.parse(JSON.stringify(openapi)));

    const names = new Set(Object.keys(openapi.components.schemas));
    const refs = JSON.stringify(openapi).matchAll(/#\/components\/schemas\/(\w+)/g);
    for (const [, name] of refs) expect(names).toContain(name);
    for (const route of ROUTES) {
      const doc = (openapi.paths as Record<string, Record<string, { parameters?: { in: string; name: string }[] }>>)[route.path][route.method.toLowerCase()];
      expect((doc.parameters ?? []).filter((p) => p.in === 'query').map((p) => p.name).sort())
        .toEqual([...(route.query ?? [])].sort());
    }
  });
});

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { dispatch, sign, verify, type Delivery } from '../functions/_shared/webhooks.ts';
import { createDatabase, type TestDatabase } from '../testing/database.ts';

const OWNER = '11111111-1111-4111-8111-111111111111';
const STRANGER = '22222222-2222-4222-8222-222222222222';
const URL_OK = 'https://hooks.example.com/calibre';

describe('Webhooks: queue, delivery and signature', () => {
  let pg: TestDatabase;
  let demoId: string;
  let orderId: string;
  let secret: string;

  const as = <T>(user: string, sql: string, args: unknown[] = []) => pg.query<T>('authenticated', user, sql, args);
  const claim = () => pg.query<Delivery>('service_role', null, 'SELECT * FROM public.claim_webhook_deliveries(20)');
  const finish = async (d: Delivery, ok: boolean, result: string) => {
    await pg.query('service_role', null, 'SELECT public.finish_webhook_delivery($1, $2, $3, $4)', [d.delivery_id, d.attempt, ok, result]);
  };
  const setNotes = (discount: number) => as(OWNER, 'SELECT public.update_order($1, $2, NULL, NULL)', [orderId, discount]);
  const makeDue = () => pg.db.query('UPDATE private.webhook_deliveries SET next_attempt_at = now()');
  const queue = async () =>
    (await pg.db.query<{ status: string; attempts: number; last_result: string | null; wait: number }>(
      `SELECT status, attempts, last_result, round(extract(epoch FROM next_attempt_at - now()) / 60)::int AS wait
       FROM private.webhook_deliveries ORDER BY id`)).rows;
  const receiver = (status: number, seen: { url: string; init: RequestInit }[] = []) =>
    (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), init: init ?? {} });
      return new Response('ok', { status });
    }) as typeof fetch;

  beforeAll(async () => {
    pg = await createDatabase();
    demoId = (await as<{ id: string }>(OWNER, 'SELECT id FROM public.start_demo()'))[0].id;
    await as(OWNER, 'SELECT public.sign_in_staff($1, $2)', [demoId, 'owner']);
    orderId = (await as<{ id: string }>(OWNER, `SELECT id FROM public.bookings WHERE number = 'CS-1037'`))[0].id;
    secret = (await as<{ w: { secret: string } }>(OWNER, 'SELECT public.create_webhook($1, $2) AS w', [demoId, URL_OK]))[0].w.secret;
  }, 60_000);
  afterAll(() => pg.close());
  beforeEach(async () => {
    await pg.db.query('DELETE FROM private.webhook_deliveries');
    await setNotes(0);
    await pg.db.query('DELETE FROM private.webhook_deliveries');
  });

  it('delivers a signed event that the receiver can verify', async () => {
    await setNotes(10);
    const seen: { url: string; init: RequestInit }[] = [];
    expect(await dispatch({ claim, finish, allowedHosts: ['hooks.example.com'], send: receiver(200, seen) }))
      .toEqual({ delivered: 1, failed: 0 });
    const { url, init } = seen[0];
    const body = String(init.body);
    const signature = new Headers(init.headers).get('Calibre-Signature') ?? '';
    const now = Math.floor(Date.now() / 1000);
    expect(url).toBe(URL_OK);
    expect(init.redirect).toBe('manual');
    expect(JSON.parse(body)).toMatchObject({ type: 'order.updated', order: 'CS-1037', actor: 'workshop' });
    expect(await verify(secret, body, signature, now)).toBe(true);
    expect(await verify(secret, body.replace('CS-1037', 'CS-1038'), signature, now)).toBe(false);
    expect(await verify('whsec_other', body, signature, now)).toBe(false);
    expect(await verify(secret, body, signature, now + 600)).toBe(false);
    expect((await queue())[0]).toMatchObject({ status: 'delivered', last_result: 'HTTP 200' });
    expect(await claim()).toEqual([]);
  });

  it('retries with growing pauses and gives up after eight attempts', async () => {
    await setNotes(10);
    const waits: number[] = [];
    for (let i = 0; i < 8; i++) {
      await makeDue();
      await dispatch({ claim, finish, allowedHosts: ['hooks.example.com'], send: receiver(503) });
      waits.push((await queue())[0].wait);
    }
    expect(waits.slice(0, 7)).toEqual([1, 2, 4, 8, 16, 32, 64]);
    expect((await queue())[0]).toMatchObject({ status: 'failed', attempts: 8, last_result: 'HTTP 503' });
    await makeDue();
    expect(await claim()).toEqual([]);
  });

  it('returns work of a crashed worker and ignores its late answer', async () => {
    await setNotes(10);
    const [lost] = await claim();
    expect(await claim()).toEqual([]);
    await makeDue();
    const [again] = await claim();
    expect(again).toMatchObject({ delivery_id: lost.delivery_id, attempt: 2 });
    await finish(lost, true, 'late');
    expect((await queue())[0].status).toBe('pending');
  });

  it('sends nothing to a host that is not on the list', async () => {
    await setNotes(10);
    const seen: { url: string; init: RequestInit }[] = [];
    expect(await dispatch({ claim, finish, allowedHosts: [], send: receiver(200, seen) })).toEqual({ delivered: 0, failed: 1 });
    expect(seen).toEqual([]);
  });

  it('queues nothing when the change itself is rolled back', async () => {
    await expect(pg.db.transaction(async (tx) => {
      await tx.query('UPDATE public.bookings SET discount_pct = 20 WHERE id = $1', [orderId]);
      throw new Error('stop');
    })).rejects.toThrow('stop');
    expect(await queue()).toEqual([]);
  });

  it('does not announce seeded history', async () => {
    await as(OWNER, 'SELECT public.reset_demo($1)', [demoId]);
    expect(await queue()).toEqual([]);
    orderId = (await as<{ id: string }>(OWNER, `SELECT id FROM public.bookings WHERE number = 'CS-1037'`))[0].id;
  });

  it('accepts only public https addresses and only from members', async () => {
    for (const url of [
      'http://example.com', 'https://127.0.0.1/x', 'https://[::1]/', 'https://localhost', 'https://metadata.google.internal/x',
      'https://user@example.com', 'https://example.com:8080', 'https://printer.local', 'https://example.com\n.evil', '',
    ]) {
      await expect(as(OWNER, 'SELECT public.create_webhook($1, $2)', [demoId, url]), url).rejects.toThrow(/validation/);
    }
    await expect(as(STRANGER, 'SELECT public.create_webhook($1, $2)', [demoId, URL_OK])).rejects.toThrow(/not_found/);
    expect(await as(STRANGER, 'SELECT * FROM public.list_webhooks($1)', [demoId])).toEqual([]);
    expect(await as(OWNER, 'SELECT url FROM public.list_webhooks($1)', [demoId])).toEqual([{ url: URL_OK }]);
    await expect(as(OWNER, 'SELECT * FROM public.claim_webhook_deliveries(5)')).rejects.toThrow(/permission denied/);
  });

  it('refuses malformed signatures', async () => {
    const good = await sign('s', 'b', 1000);
    for (const header of ['', 't=1000', good.replace('v1=', 'v2='), `${good}00`]) {
      expect(await verify('s', 'b', header, 1000)).toBe(false);
    }
  });
});

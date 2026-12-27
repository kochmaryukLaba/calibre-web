import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SUPABASE_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../supabase',
);
const OWNER = '11111111-1111-4111-8111-111111111111';
const STRANGER = '22222222-2222-4222-8222-222222222222';

const read = (file: string) =>
  fs.readFileSync(path.join(SUPABASE_DIR, file), 'utf8').replaceAll('\r\n', '\n');
const migrations = fs.readdirSync(path.join(SUPABASE_DIR, 'migrations')).sort();

describe('Supabase additional work and client changes (PGlite)', () => {
  let db: PGlite;
  let demoId: string;

  const as = <T>(user: string, fn: (tx: Transaction) => Promise<T>) =>
    db.transaction(async (tx) => {
      await tx.exec(
        `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${user}', true);`,
      );
      return fn(tx);
    });
  const one = async <T>(user: string, sql: string, args: unknown[] = []) =>
    as(user, async (tx) => (await tx.query<T>(sql, args)).rows[0]);

  interface Row { id: string; total: number; subtotal: number; ends_at: Date; status: string }

  /** Dress order for one watchmaker: regulation, $95 and 55 min, moved onto the bench */
  const benchOrder = async (watchmaker: string, startsAt: string) => {
    const b = await one<Row>(OWNER, 'SELECT * FROM public.create_booking($1, $2::jsonb)', [
      demoId,
      JSON.stringify({
        watch_class: 'dress', watchmaker_id: watchmaker, starts_at: startsAt,
        client_name: 'Test Client', client_phone: '+1 (212) 555-0103',
        watch_brand: 'Delaurine', watch_model: 'Carré',
        items: [{ service_id: 'regulation', zone_id: 'movement' }],
      }),
    ]);
    await one(OWNER, 'SELECT * FROM public.set_status($1, $2)', [b.id, 'in_service']);
    return b;
  };
  const propose = (id: string, service = 'crystal_replace', zone: string | null = 'crystal', note = 'Found on the bench') =>
    one<{ id: string; price: number; minutes: number }>(
      OWNER, 'SELECT * FROM public.propose_work($1, $2, $3, $4)', [id, service, zone, note]);
  const decide = (id: string, decision: string, user = OWNER) =>
    one<Row>(user, 'SELECT * FROM public.decide_work($1, $2)', [id, decision]);

  beforeAll(async () => {
    db = new PGlite({ extensions: { btree_gist } });
    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated;
    `);
    for (const file of migrations) await db.exec(read(`migrations/${file}`));
    demoId = (await one<{ id: string }>(OWNER, 'SELECT id FROM public.start_demo()')).id;
    await one(OWNER, 'SELECT public.sign_in_staff($1, $2)', [demoId, 'owner']);
  }, 30_000);
  afterAll(() => db.close());

  it('keeps apply_all.sql identical to the migrations', () => {
    expect(read('apply_all.sql')).toBe(migrations.map((f) => read(`migrations/${f}`)).join(''));
  });

  it('seeds one pending request at the catalog price, also after a reset', async () => {
    const sql = `SELECT r.price, r.minutes, r.status, b.number FROM public.work_requests r
      JOIN public.bookings b ON b.id = r.booking_id WHERE r.demo_id = $1`;
    const expected = { price: 260, minutes: 85, status: 'pending', number: 'CS-1035' };
    expect(await one(OWNER, sql, [demoId])).toEqual(expected);
    await one(OWNER, 'SELECT * FROM public.reset_demo($1)', [demoId]);
    const rows = await as(OWNER, (tx) => tx.query(sql, [demoId]));
    expect(rows.rows).toEqual([expected]);
  });

  it('approval adds the item, applies the discount and moves completion', async () => {
    const order = await benchOrder('claire', '2027-02-01T17:00:00Z');
    // Work ran late, so approval has to cross the closing time
    await db.query(`UPDATE public.bookings SET ends_at = ends_at + interval '30 minutes' WHERE id = $1`, [order.id]);
    await one(OWNER, 'SELECT * FROM public.update_order($1, 10)', [order.id]);
    const request = await propose(order.id);
    expect(request).toMatchObject({ price: 180, minutes: 60 });
    const after = await decide(request.id, 'approved');
    expect(after).toMatchObject({ subtotal: 275, total: 248 });
    // 18:25 + 60 min crosses the 19:00 closing time
    expect(after.ends_at.toISOString()).toBe('2027-02-02T10:25:00.000Z');
    const items = await one(OWNER, 'SELECT count(*)::int AS n, sum(price)::int AS sum FROM public.booking_items WHERE booking_id = $1', [order.id]);
    expect(items).toEqual({ n: 2, sum: 275 });
    await expect(decide(request.id, 'declined')).rejects.toThrow(/validation/);
    await expect(propose(order.id)).rejects.toThrow(/already in the order/);
  });

  it('declining changes nothing, and open requests hold back "ready"', async () => {
    const order = await benchOrder('claire', '2027-02-03T10:00:00Z');
    const request = await propose(order.id);
    await expect(propose(order.id)).rejects.toThrow(/validation/);
    await expect(one(OWNER, 'SELECT * FROM public.set_status($1, $2)', [order.id, 'ready'])).rejects.toThrow(/not answered/);
    const after = await decide(request.id, 'declined');
    expect(after).toMatchObject({ subtotal: 95, total: 95, ends_at: order.ends_at });
    expect(await one(OWNER, 'SELECT * FROM public.set_status($1, $2)', [order.id, 'ready'])).toMatchObject({ status: 'ready' });
    await expect(propose(order.id)).rejects.toThrow(/on the bench/);
  });

  it('validates service, zone and note', async () => {
    const order = await benchOrder('claire', '2027-02-04T10:00:00Z');
    await expect(propose(order.id, 'nope')).rejects.toThrow(/validation/);
    await expect(propose(order.id, 'crystal_replace', 'dial')).rejects.toThrow(/validation/);
    await expect(propose(order.id, 'ultrasonic', 'dial')).rejects.toThrow(/validation/);
    await expect(propose(order.id, 'crystal_replace', 'crystal', '  ')).rejects.toThrow(/validation/);
  });

  it('never overlaps the next appointment and rolls back completely', async () => {
    const order = await benchOrder('marco', '2027-02-08T10:00:00Z');
    const request = await propose(order.id);
    await benchOrder('marco', '2027-02-08T11:00:00Z');
    await expect(decide(request.id, 'approved')).rejects.toThrow(/slot_taken/);
    await expect(propose(order.id, 'dial_restore', 'dial')).rejects.toThrow(/slot_taken/);
    expect(await one(OWNER, `SELECT b.subtotal, r.status,
      (SELECT count(*)::int FROM public.booking_items i WHERE i.booking_id = b.id) AS items
      FROM public.bookings b JOIN public.work_requests r ON r.booking_id = b.id WHERE b.id = $1`, [order.id]))
      .toEqual({ subtotal: 95, status: 'pending', items: 1 });
    await one(OWNER, 'SELECT * FROM public.set_status($1, $2)', [order.id, 'cancelled']);
    expect(await one(OWNER, 'SELECT status FROM public.work_requests WHERE id = $1', [request.id])).toEqual({ status: 'withdrawn' });
  });

  it('lets the client move or cancel a received booking only', async () => {
    const book = (startsAt: string) => one<Row>(OWNER, 'SELECT * FROM public.create_booking($1, $2::jsonb)', [
      demoId,
      JSON.stringify({
        watch_class: 'dress', watchmaker_id: 'kenji', starts_at: startsAt,
        client_name: 'Test Client', client_phone: '+1 (212) 555-0103',
        watch_brand: 'Delaurine', watch_model: 'Carré',
        items: [{ service_id: 'overhaul', zone_id: 'movement' }],
      }),
    ]);
    const move = (id: string, to: string | null, user = OWNER) =>
      one<Row & { rescheduled_from: Date; starts_at: Date }>(user, 'SELECT * FROM public.reschedule_booking($1, $2)', [id, to]);
    const cancel = (id: string, user = OWNER) =>
      one<Row>(user, 'SELECT * FROM public.cancel_booking($1)', [id]);

    const order = await book('2027-03-01T10:00:00Z');
    await book('2027-03-03T10:00:00Z');
    // 240 min from 17:00: two hours today, two tomorrow. It may overlap its own old time.
    const moved = await move(order.id, '2027-03-01T17:00:00Z');
    expect(moved.ends_at.toISOString()).toBe('2027-03-02T12:00:00.000Z');
    expect(moved.rescheduled_from.toISOString()).toBe('2027-03-01T10:00:00.000Z');
    expect(moved.total).toBe(order.total);

    await expect(move(order.id, '2027-03-03T12:00:00Z')).rejects.toThrow(/slot_taken/);
    for (const bad of ['2020-01-01T10:00:00Z', '2027-03-05T18:00:00Z', '2027-03-05T09:00:00Z', '2027-03-05T10:30:00Z', '2027-03-01T17:00:00Z', null]) {
      await expect(move(order.id, bad)).rejects.toThrow(/validation/);
    }
    await expect(move(order.id, '2027-03-05T10:00:00Z', STRANGER)).rejects.toThrow(/not_found/);
    await expect(cancel(order.id, STRANGER)).rejects.toThrow(/not_found/);

    expect(await cancel(order.id)).toMatchObject({ status: 'cancelled', cancelled_by_client: true });
    await expect(cancel(order.id)).rejects.toThrow(/validation/);
    await book('2027-03-01T17:00:00Z');

    const onBench = await benchOrder('kenji', '2027-03-08T10:00:00Z');
    await expect(move(onBench.id, '2027-03-09T10:00:00Z')).rejects.toThrow(/validation/);
    await expect(cancel(onBench.id)).rejects.toThrow(/validation/);
  });

  it('stores serial numbers and seeds an earlier history', async () => {
    const payload = (serial?: string) => JSON.stringify({
      watch_class: 'dress', watchmaker_id: 'claire', starts_at: '2027-04-01T10:00:00Z',
      client_name: 'Test Client', client_phone: '+1 (212) 555-0103',
      watch_brand: 'Delaurine', watch_model: 'Carré', watch_serial: serial,
      items: [{ service_id: 'ultrasonic', zone_id: null }],
    });
    const create = (body: string) => one<Row>(OWNER, 'SELECT * FROM public.create_booking($1, $2::jsonb)', [demoId, body]);
    const serialOf = (id: string) => one(OWNER,
      'SELECT w.serial FROM public.watches w JOIN public.bookings b ON b.watch_id = w.id WHERE b.id = $1', [id]);
    const save = (id: string, serial: string, user = OWNER) =>
      one(user, 'SELECT public.set_watch_serial($1, $2)', [id, serial]);

    await expect(create(payload('--1'))).rejects.toThrow(/validation/);
    const order = await create(payload(' AB 12-3 '));
    expect(await serialOf(order.id)).toEqual({ serial: 'AB 12-3' });
    await save(order.id, '');
    expect(await serialOf(order.id)).toEqual({ serial: '' });
    await expect(save(order.id, 'x'.repeat(25))).rejects.toThrow(/validation/);
    await expect(save(order.id, 'ABC', STRANGER)).rejects.toThrow(/not_found/);
    await expect(one(OWNER, 'SELECT * FROM private.create_booking_base($1, $2::jsonb)', [demoId, payload()])).rejects.toThrow(/permission denied/);

    const history = await as(OWNER, (tx) => tx.query(`SELECT b.number, b.subtotal, sum(i.price)::int AS items,
      sum(i.minutes)::int AS minutes FROM public.bookings b JOIN public.watches w ON w.id = b.watch_id
      JOIN public.booking_items i ON i.booking_id = b.id
      WHERE w.demo_id = $1 AND w.serial = 'DX-7741 2905' GROUP BY b.id ORDER BY b.starts_at`, [demoId]));
    expect(history.rows).toEqual([
      { number: 'CS-0412', subtotal: 830, items: 830, minutes: 455 },
      { number: 'CS-0768', subtotal: 255, items: 255, minutes: 135 },
      { number: 'CS-1035', subtotal: 830, items: 830, minutes: 455 },
    ]);
  });

  it('isolates sessions, forbids direct writes and anonymous calls', async () => {
    const order = await benchOrder('claire', '2027-02-05T10:00:00Z');
    const request = await propose(order.id);
    expect(await one(STRANGER, 'SELECT count(*)::int AS n FROM public.work_requests')).toEqual({ n: 0 });
    await expect(decide(request.id, 'approved', STRANGER)).rejects.toThrow(/not_found/);
    await expect(one(STRANGER, 'SELECT public.withdraw_work($1)', [request.id])).rejects.toThrow(/not_found/);
    await expect(one(STRANGER, 'SELECT * FROM public.propose_work($1, $2, $3, $4)', [order.id, 'ultrasonic', null, 'x'])).rejects.toThrow(/not_found/);
    await expect(one(OWNER, 'UPDATE public.work_requests SET price = 1')).rejects.toThrow(/permission denied/);
    await expect(db.transaction(async (tx) => {
      await tx.exec('SET LOCAL ROLE anon');
      await tx.query('SELECT public.withdraw_work($1)', [request.id]);
    })).rejects.toThrow(/permission denied/);
    await one(OWNER, 'SELECT public.withdraw_work($1)', [request.id]);
    await expect(decide(request.id, 'approved')).rejects.toThrow(/validation/);
  });
});

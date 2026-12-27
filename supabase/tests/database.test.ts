import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CATALOG } from '../../src/data/catalog.ts';
import { mapSnapshot } from '../../src/data/SupabaseSource.ts';
import { calculateWorkshopKpi } from '../../src/domain/kpi.ts';
import { describeOrderEvent } from '../../src/domain/orderEvents.ts';
import { buildOrderViews } from '../../src/domain/orderView.ts';
import { getAvailableSlots } from '../../src/domain/schedule.ts';
import type { Booking } from '../../src/domain/types.ts';
import { createDatabase, type TestDatabase } from '../testing/database.ts';

const OWNER = '11111111-1111-4111-8111-111111111111';
const STRANGER = '22222222-2222-4222-8222-222222222222';

const newOrder = {
  watch_class: 'dress',
  watchmaker_id: 'kenji',
  starts_at: '2031-03-03T10:00:00Z',
  client_name: 'Nora Lane',
  client_phone: '+1 (212) 555-0107',
  watch_brand: 'Delaurine',
  watch_model: 'Carré',
  items: [{ service_id: 'regulation', zone_id: 'movement' }],
};

interface Row { id: string; number: string; total: number; starts_at: Date; ends_at: Date; status: string }
interface EventRow { id: number; kind: string; actor: string; data: Record<string, unknown> }

describe('Database: history, retries and server-side reads', () => {
  let pg: TestDatabase;
  let demoId: string;

  const as = <T>(user: string, sql: string, args: unknown[] = []) => pg.query<T>('authenticated', user, sql, args);
  const book = async (payload: object, user = OWNER) =>
    (await as<Row>(user, 'SELECT * FROM public.create_booking($1, $2::jsonb)', [demoId, JSON.stringify(payload)]))[0];
  const history = (bookingId: string, user = OWNER) =>
    as<EventRow>(user, 'SELECT id, kind, actor, data FROM public.order_events WHERE booking_id = $1 ORDER BY id', [bookingId]);

  beforeAll(async () => {
    pg = await createDatabase();
    demoId = (await as<{ id: string }>(OWNER, 'SELECT id FROM public.start_demo()'))[0].id;
    await as(OWNER, 'SELECT public.sign_in_staff($1, $2)', [demoId, 'owner']);
  }, 60_000);
  afterAll(() => pg.close());

  it('records every change of an order once, with who made it', async () => {
    const order = await book({ ...newOrder, starts_at: '2031-03-04T10:00:00Z' });
    const reading = JSON.stringify([{ stage: 'before', rate_spd: -8.2, amplitude_deg: 250, beat_error_ms: 0.9, water_atm: 3 }]);
    const marks = JSON.stringify([{ x: 0.4, y: 0.2, kind: 'scratch', note: 'Lug' }]);
    await as(OWNER, 'SELECT public.reschedule_booking($1, $2)', [order.id, '2031-03-05T11:00:00Z']);
    await as(OWNER, 'SELECT public.set_status($1, $2)', [order.id, 'diagnostics']);
    // The order card saves everything together, so the second save changes nothing
    for (let i = 0; i < 2; i++) {
      await as(OWNER, 'SELECT public.save_intake_marks($1, $2::jsonb)', [order.id, marks]);
      await as(OWNER, 'SELECT public.save_timing_readings($1, $2::jsonb)', [order.id, reading]);
      await as(OWNER, 'SELECT public.update_order($1, 10, NULL, NULL)', [order.id]);
    }
    const [request] = await as<{ id: string }>(OWNER, 'SELECT * FROM public.propose_work($1, $2, $3, $4)',
      [order.id, 'crystal_replace', 'crystal', 'Chipped']);
    await as(OWNER, 'SELECT public.decide_work($1, $2)', [request.id, 'declined']);

    expect((await history(order.id)).map((e) => `${e.kind} ${e.actor}`)).toEqual([
      'order.created client',
      'order.rescheduled client',
      'order.status_changed workshop',
      'intake.recorded workshop',
      'timing.recorded workshop',
      'order.updated workshop',
      'work.proposed workshop',
      'work.declined client',
    ]);
  });

  it('attributes a cancellation to the client who made it', async () => {
    const order = await book({ ...newOrder, starts_at: '2031-03-10T10:00:00Z' });
    await as(OWNER, 'SELECT public.cancel_booking($1)', [order.id]);
    expect((await history(order.id)).at(-1)).toMatchObject({
      kind: 'order.status_changed', actor: 'client', data: { from: 'received', to: 'cancelled' },
    });
  });

  it('keeps history append-only, even for the table owner', async () => {
    await expect(pg.db.query(`UPDATE public.order_events SET actor = 'client'`)).rejects.toThrow(/append-only/);
    await expect(pg.db.query('DELETE FROM public.order_events')).rejects.toThrow(/append-only/);
    await expect(as(OWNER, `INSERT INTO public.order_events (demo_id, booking_id, kind, actor)
      SELECT demo_id, id, 'order.created', 'client' FROM public.bookings LIMIT 1`)).rejects.toThrow(/permission denied/);
  });

  it('hides history and reads from other sessions', async () => {
    expect(await as(STRANGER, 'SELECT * FROM public.order_events')).toEqual([]);
    expect(await as(STRANGER, 'SELECT public.get_snapshot($1) AS s', [demoId])).toEqual([{ s: null }]);
    const [{ r }] = await as<{ r: { active_orders: number } }>(STRANGER, 'SELECT public.workshop_report($1) AS r', [demoId]);
    expect(r.active_orders).toBe(0);
    await expect(pg.query('anon', null, 'SELECT public.get_snapshot($1)', [demoId])).rejects.toThrow(/permission denied/);
  });

  it('resets a session although its history is append-only', async () => {
    const [demo] = await as<{ id: string }>(STRANGER, 'SELECT id FROM public.start_demo()');
    const count = async () =>
      (await as<{ n: number }>(STRANGER, 'SELECT count(*)::int AS n FROM public.order_events'))[0].n;
    const seeded = await count();
    expect(seeded).toBeGreaterThan(6);
    await as(STRANGER, 'SELECT public.reset_demo($1)', [demo.id]);
    expect(await count()).toBe(seeded);
  });

  it('returns the same order when a booking is retried with the same key', async () => {
    const payload = { ...newOrder, starts_at: '2031-03-12T10:00:00Z', idempotency_key: 'retry-0001' };
    const first = await book(payload);
    expect((await book(payload)).id).toBe(first.id);
    await expect(book({ ...payload, client_name: 'Someone Else' })).rejects.toThrow(/idempotency_conflict/);
  });

  it('does not burn the key when a booking is refused', async () => {
    const payload = { ...newOrder, starts_at: '2031-03-12T10:00:00Z', idempotency_key: 'retry-0002' };
    await expect(book(payload)).rejects.toThrow(/slot_taken/);
    expect((await book({ ...payload, starts_at: '2031-03-13T10:00:00Z' })).number).toMatch(/^CS-/);
  });

  it('accepts only studio slots', async () => {
    await expect(book({ ...newOrder, starts_at: '2031-03-14T03:17:00Z' })).rejects.toThrow(/studio slot/);
    await expect(book({ ...newOrder, starts_at: '2031-03-14T18:00:00Z' })).rejects.toThrow(/studio slot/);
  });

  it('refuses a service on a zone it does not belong to when an order is edited', async () => {
    const order = await book({ ...newOrder, starts_at: '2031-03-17T10:00:00Z' });
    const edit = (items: object[]) =>
      as<Row>(OWNER, 'SELECT * FROM public.update_order($1, NULL, NULL, $2::jsonb)', [order.id, JSON.stringify(items)]);
    await expect(edit([{ service_id: 'overhaul', zone_id: 'crystal' }])).rejects.toThrow(/invalid zone_id/);
    await expect(edit([{ service_id: 'overhaul', zone_id: 'movement', price: 1 }])).rejects.toThrow(/prices are rejected/);
    const twice = { service_id: 'ultrasonic', zone_id: null };
    await expect(edit([twice, twice])).rejects.toThrow(/listed twice/);
    expect((await edit([{ service_id: 'overhaul', zone_id: 'movement' }]))[0].total).toBe(420);
  });

  it('computes the same slots and report in SQL as in the browser', async () => {
    const rows = await as<Record<string, unknown>>(OWNER, 'SELECT * FROM public.bookings');
    const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
    const bookings = rows.map((r) => ({
      id: r.id, watchmakerId: r.watchmaker_id, status: r.status, total: r.total,
      startsAt: iso(r.starts_at), endsAt: iso(r.ends_at), deliveredAt: iso(r.delivered_at),
    })) as unknown as Booking[];

    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    for (const dateUtc of [tomorrow, '2031-03-03', '2031-03-05', '2031-03-13']) {
      for (const durationMinutes of [55, 455]) {
        for (const watchmakerId of ['any', 'kenji']) {
          const sql = await as<{ watchmaker_id: string; available_watchmaker_ids: string[]; starts_at: Date; ends_at: Date }>(
            OWNER, 'SELECT * FROM public.get_slots($1, $2, $3, $4)', [demoId, dateUtc, durationMinutes, watchmakerId]);
          expect(sql.map((s) => ({
            watchmakerId: s.watchmaker_id, availableWatchmakerIds: s.available_watchmaker_ids,
            startsAt: iso(s.starts_at), endsAt: iso(s.ends_at),
          }))).toEqual(getAvailableSlots({
            catalog: CATALOG, bookings, dateUtc, durationMinutes, watchmakerId, nowIso: new Date().toISOString(),
          }));
        }
      }
    }

    const [{ r }] = await as<{ r: Record<string, unknown> }>(OWNER, 'SELECT public.workshop_report($1) AS r', [demoId]);
    const kpi = calculateWorkshopKpi(CATALOG, bookings, new Date().toISOString());
    expect(kpi.revenue30d).toBeGreaterThan(0);
    expect(kpi.bookedMinutes7d).toBeGreaterThan(0);
    expect(r).toEqual({
      revenue_30d: kpi.revenue30d,
      delivered_30d: kpi.deliveredCount30d,
      average_ticket_30d: kpi.averageTicket30d,
      active_orders: kpi.activeOrdersCount,
      booked_minutes_7d: kpi.bookedMinutes7d,
      available_minutes_7d: kpi.availableMinutes7d,
      bench_load_7d_pct: kpi.watchmakerLoad7dPct,
      daily_revenue: kpi.dailyRevenue30d.map((d) => ({ date: d.date, revenue: d.revenue, orders: d.count })),
    });
  });

  it('gives the interface a complete snapshot in one call', async () => {
    const [{ s }] = await as<{ s: Parameters<typeof mapSnapshot>[0] }>(OWNER, 'SELECT public.get_snapshot($1) AS s', [demoId]);
    const orders = buildOrderViews(mapSnapshot(s), CATALOG);
    const chronograph = orders.find((o) => o.number === 'CS-1035');
    expect(chronograph).toMatchObject({
      status: 'in_service', total: 830, totalMinutes: 455,
      client: { name: 'Arthur Pendelton' }, watch: { serial: 'DX-7741 2905', watchClass: 'chronograph' },
    });
    expect(chronograph?.workRequests[0]).toMatchObject({ status: 'pending', price: 260 });
    for (const order of orders) {
      expect(order.items.length).toBeGreaterThan(0);
      expect(order.events.length).toBeGreaterThan(0);
      for (const event of order.events) expect(describeOrderEvent(event)).not.toMatch(/undefined|NaN|Invalid/);
      expect(JSON.stringify(order)).not.toContain('undefined');
    }
  });

  it('leaves no private helper open to clients', async () => {
    const { rows } = await pg.db.query<{ name: string }>(`
      SELECT p.proname AS name FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname IN ('public', 'private') AND p.prosecdef
        AND has_function_privilege('anon', p.oid, 'EXECUTE')
        AND p.proname NOT LIKE 'gbt%' ORDER BY 1`);
    expect(rows.map((r) => r.name)).toEqual(['api_call']);
    const open = await pg.db.query<{ name: string }>(`
      SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('public', 'private') AND c.relkind = 'r' AND NOT c.relrowsecurity`);
    expect(open.rows).toEqual([]);
  });
});

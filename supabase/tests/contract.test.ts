import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { LocalSource } from '../../src/data/LocalSource.ts';
import { SupabaseSource } from '../../src/data/SupabaseSource.ts';
import type { DataSource } from '../../src/data/DataSource.ts';
import { DataSourceError, type DataSnapshot, type StaffRole } from '../../src/domain/types.ts';
import { createDatabase, type TestDatabase } from '../testing/database.ts';

/**
 * The website must behave the same with and without a server: one scenario runs
 * against LocalSource and against SupabaseSource, which talks to the real SQL.
 */
const USER = '11111111-1111-4111-8111-111111111111';
const state = vi.hoisted(() => ({ rpc: null as unknown }));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => {
    const channel = { on: () => channel, subscribe: () => channel };
    return {
      auth: { getSession: async () => ({ data: { session: { user: USER } } }) },
      channel: () => channel,
      removeChannel: async () => 'ok',
      rpc: state.rpc,
    };
  },
}));

/** Answers the way PostgREST does: JSON values, an array only for set-returning functions. */
function rpcOver({ query, db }: TestDatabase) {
  return (name: string, args: Record<string, unknown> = {}) => {
    const run = async () => {
      try {
        const names = Object.keys(args);
        const [{ proretset }] = (await db.query<{ proretset: boolean }>(
          `SELECT proretset FROM pg_proc WHERE proname = $1 AND pronamespace = 'public'::regnamespace`, [name])).rows;
        const rows = await query<{ row: unknown }>('authenticated', USER,
          `SELECT to_jsonb(r) AS row FROM public.${name}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) r`,
          Object.values(args));
        return { data: proretset ? rows.map((r) => r.row) : (rows[0]?.row ?? null), error: null };
      } catch (error) {
        return { data: null, error: { message: (error as Error).message } };
      }
    };
    const answer = run();
    return Object.assign(answer, { single: () => answer });
  };
}

const BEFORE_TODAY = (iso: string | null) => iso !== null && Date.parse(iso) < Date.now() - 60_000;

/** Everything the screens read, with order numbers instead of ids and no clock noise. */
function comparable(s: DataSnapshot) {
  const number = new Map(s.bookings.map((b) => [b.id, b.number]));
  const client = new Map(s.clients.map((c) => [c.id, c]));
  const watch = new Map(s.watches.map((w) => [w.id, w]));
  const of = <T extends { bookingId: string }>(rows: T[], id: string, pick: (row: T) => unknown) =>
    rows.filter((r) => r.bookingId === id).map((r) => JSON.stringify(pick(r))).sort();
  const at = (iso: string | null) => (BEFORE_TODAY(iso) ? iso : iso && 'now');
  return {
    nextNumber: s.session.nextNumber,
    staff: s.staff,
    clients: s.clients.map((c) => `${c.name} ${c.phone}`).sort(),
    watches: s.watches.map((w) => `${w.brand} ${w.model} ${w.serial}`).sort(),
    bookings: [...s.bookings].sort((a, b) => a.number.localeCompare(b.number)).map((b) => ({
      ...b,
      id: number.get(b.id),
      createdAt: at(b.createdAt),
      deliveredAt: at(b.deliveredAt),
      clientId: client.get(b.clientId)?.name,
      watchId: { ...watch.get(b.watchId), id: '', clientId: '' },
      items: of(s.bookingItems, b.id, (i) => [i.serviceId, i.zoneId, i.serviceName, i.price, i.minutes]),
      marks: of(s.intakeMarks, b.id, (m) => [m.x, m.y, m.kind, m.note]),
      timing: of(s.timingReadings, b.id, (t) => [t.stage, t.rateSpd, t.amplitudeDeg, t.beatErrorMs, t.waterAtm]),
      work: of(s.workRequests, b.id, (r) => [r.serviceId, r.zoneId, r.price, r.minutes, r.note, r.status, r.decidedAt !== null]),
      photos: of(s.photos, b.id, (p) => [p.stage, p.caption, p.asset]),
      events: of(s.orderEvents, b.id, (e) => [e.kind, e.actor, Object.entries(e.data)
        .map(([k, v]) => [k, typeof v === 'string' && /^\d{4}-/.test(v) ? Date.parse(v) : v])
        .sort((x, y) => String(x[0]).localeCompare(String(y[0])))]),
    })),
  };
}

const day = (offset: number, hour: number) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset, hour)).toISOString();
};
const id = async (source: DataSource, number: string) =>
  (await source.getSnapshot()).bookings.find((b) => b.number === number)!.id;
const order = (startsAt: string, watchmakerId = 'claire') => ({
  watchClass: 'chronograph' as const, watchmakerId, startsAt, handoffMode: 'studio' as const,
  clientName: 'Oliver Sterling', clientPhone: '+1 (415) 555-0190',
  watchBrand: 'Aldermoor', watchModel: 'Orbit Chronograph', watchReference: 'AO.4210.01',
  watchSerial: 'DX-9000 1234', watchFinish: 'chrono_salmon', notes: 'Keep the patina',
  items: [{ serviceId: 'overhaul', zoneId: 'movement' as const }, { serviceId: 'pressure_test', zoneId: null }],
});

const PHOTO = `data:image/jpeg;base64,/9j/${'A'.repeat(200)}`;
const as = (role: StaffRole, watchmakerId: string | null = null) => (s: DataSource) => s.signIn({ role, watchmakerId });

type Step = [name: string, run: (source: DataSource) => Promise<unknown>];
const STEPS: Step[] = [
  ['free times of any watchmaker', (s) => s.getSlots({ dateUtc: day(9, 0).slice(0, 10), durationMinutes: 410, watchmakerId: 'any' })],
  ['free times next to a busy bench', (s) => s.getSlots({ dateUtc: day(3, 0).slice(0, 10), durationMinutes: 60, watchmakerId: 'henrik' })],
  ['book', async (s) => { await s.createBooking(order(day(9, 12))); }],
  ['refuse the same time twice', (s) => s.createBooking(order(day(9, 13)))],
  ['refuse a malformed finish', (s) => s.createBooking({ ...order(day(12, 12)), watchFinish: '<b>' })],
  ['refuse a service on the wrong part', (s) => s.createBooking({ ...order(day(12, 12)), items: [{ serviceId: 'overhaul', zoneId: 'dial' }] })],
  ['move the visit', async (s) => { await s.rescheduleBooking(await id(s, 'CS-1041'), day(10, 11)); }],
  ['refuse workshop work to a client', async (s) => s.setStatus(await id(s, 'CS-1041'), 'diagnostics')],
  ['refuse photos to a client', async (s) => s.addPhoto(await id(s, 'CS-1041'), { stage: 'intake', caption: '', image: PHOTO })],
  ['refuse an unknown watchmaker at sign-in', as('watchmaker', 'nobody')],
  ['refuse a watchmaker without a name', as('watchmaker')],
  ['sign in at the front desk', as('reception')],
  ['refuse timing to the front desk', async (s) => s.saveTimingReadings(await id(s, 'CS-1041'), [])],
  ['refuse extra work to the front desk', async (s) => s.proposeWork(await id(s, 'CS-1035'), { serviceId: 'dial_restore', zoneId: 'dial', note: 'Loose index' })],
  ['front desk adds a photo', async (s) => s.addPhoto(await id(s, 'CS-1041'), { stage: 'intake', caption: ' Crown side ', image: PHOTO })],
  ['the photo comes back unchanged', async (s) => { const p = (await s.getSnapshot()).photos.find((x) => x.caption === 'Crown side')!; return s.getPhoto(p.id); }],
  ['refuse a file that is not a JPEG', async (s) => s.addPhoto(await id(s, 'CS-1041'), { stage: 'intake', caption: '', image: PHOTO.replace('/9j/', 'AAAA') })],
  ['refuse a photo for a closed order', async (s) => s.addPhoto(await id(s, 'CS-1031'), { stage: 'finished', caption: '', image: PHOTO })],
  ['front desk removes the photo', async (s) => s.removePhoto((await s.getSnapshot()).photos.find((x) => x.caption === 'Crown side')!.id)],
  ['sign in as a watchmaker', as('watchmaker', 'henrik')],
  ['refuse the order of a colleague', async (s) => s.saveIntakeMarks(await id(s, 'CS-1041'), [])],
  ['refuse prices to a watchmaker', async (s) => s.updateOrder(await id(s, 'CS-1035'), { discountPct: 30 })],
  ['refuse moving to a watchmaker', async (s) => s.moveOrder(await id(s, 'CS-1040'), day(14, 11), 'henrik')],
  ['refuse cancelling to a watchmaker', async (s) => s.setStatus(await id(s, 'CS-1040'), 'cancelled')],
  ['watchmaker measures an order of their own', async (s) => s.saveTimingReadings(await id(s, 'CS-1035'), [{ stage: 'after', rateSpd: 1.2, amplitudeDeg: 290, beatErrorMs: 0.2, waterAtm: 10 }])],
  ['sign out', (s) => s.signOut()],
  ['refuse a serial number after signing out', async (s) => s.setWatchSerial(await id(s, 'CS-1038'), 'HW 555-01')],
  ['sign in as the owner', as('owner')],
  ['discount and other work', async (s) => { await s.updateOrder(await id(s, 'CS-1041'), { discountPct: 10, notes: 'Agreed by phone', items: [{ serviceId: 'overhaul', zoneId: 'movement' }] }); }],
  ['workshop gives it to another watchmaker', async (s) => { const b = await id(s, 'CS-1041'); await s.moveOrder(b, day(10, 11), 'marco'); }],
  ['workshop moves it to another time', async (s) => { await s.moveOrder(await id(s, 'CS-1041'), day(11, 12), 'marco'); }],
  ['refuse a move that changes nothing', async (s) => s.moveOrder(await id(s, 'CS-1041'), day(11, 12), 'marco')],
  ['refuse an unknown watchmaker', async (s) => s.moveOrder(await id(s, 'CS-1041'), day(12, 12), 'nobody')],
  ['refuse a closed studio', async (s) => s.moveOrder(await id(s, 'CS-1041'), day(12, 19), 'marco')],
  ['refuse a busy watchmaker', async (s) => { await s.createBooking(order(day(13, 12), 'kenji')); await s.moveOrder(await id(s, 'CS-1041'), day(13, 13), 'kenji'); }],
  ['refuse extra work before the bench', async (s) => s.proposeWork(await id(s, 'CS-1041'), { serviceId: 'dial_restore', zoneId: 'dial', note: 'Loose index' })],
  ['start diagnostics', async (s) => { await s.setStatus(await id(s, 'CS-1041'), 'diagnostics'); }],
  ['refuse to move a started order', async (s) => s.rescheduleBooking(await id(s, 'CS-1041'), day(11, 11))],
  ['refuse to move an order on the bench', async (s) => s.moveOrder(await id(s, 'CS-1041'), day(14, 11), 'claire')],
  ['intake marks', (s) => id(s, 'CS-1041').then((b) => s.saveIntakeMarks(b, [{ x: 0.5, y: 0.25, kind: 'dent', note: 'Crown side' }]))],
  ['timing', (s) => id(s, 'CS-1041').then((b) => s.saveTimingReadings(b, [{ stage: 'before', rateSpd: -7.5, amplitudeDeg: 250, beatErrorMs: 0.9, waterAtm: 3 }]))],
  ['propose extra work', async (s) => { await s.proposeWork(await id(s, 'CS-1041'), { serviceId: 'dial_restore', zoneId: 'dial', note: 'Loose index' }); }],
  ['refuse ready while the client is asked', async (s) => s.setStatus(await id(s, 'CS-1041'), 'ready')],
  ['client approves', async (s) => { await s.decideWork((await s.getSnapshot()).workRequests.find((r) => r.note === 'Loose index')!.id, 'approved'); }],
  ['client declines the seeded request', async (s) => { await s.decideWork((await s.getSnapshot()).workRequests.find((r) => r.serviceId === 'crystal_replace')!.id, 'declined'); }],
  ['deliver', async (s) => { await s.setStatus(await id(s, 'CS-1041'), 'delivered'); }],
  ['serial number', async (s) => s.setWatchSerial(await id(s, 'CS-1038'), 'HW 555-01')],
  ['refuse a bad serial', async (s) => s.setWatchSerial(await id(s, 'CS-1038'), '-')],
  ['client cancels', async (s) => { await s.cancelBooking(await id(s, 'CS-1040')); }],
  ['refuse to revive a cancelled order', async (s) => s.setStatus(await id(s, 'CS-1040'), 'received')],
  ['reset', async (s) => { await s.resetDemo(); }],
];

describe('the same site on local data and on the database', () => {
  let database: TestDatabase;
  let cloud: SupabaseSource;
  let local: LocalSource;

  beforeAll(async () => {
    database = await createDatabase();
    state.rpc = rpcOver(database);
    cloud = await SupabaseSource.connect('https://example.test', 'publishable', 30_000);
    const store = new Map<string, string>();
    local = new LocalSource({
      storageKey: 'contract',
      storage: {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => void store.set(k, v),
        removeItem: (k) => void store.delete(k),
      },
    });
  }, 60_000);

  afterAll(async () => {
    cloud?.dispose();
    local?.dispose();
    await database?.close();
  });

  it('starts from the same orders', async () => {
    expect(comparable(await cloud.getSnapshot())).toEqual(comparable(await local.getSnapshot()));
  });

  it('brings a second device back to the session it joined', async () => {
    const other = '33333333-3333-4333-8333-333333333333';
    const call = (sql: string, args: unknown[] = []) =>
      database.query<{ id: string; pair_code: string }>('authenticated', other, sql, args);
    const { session } = await cloud.getSnapshot();
    const [own] = await call('SELECT * FROM public.start_demo()');
    expect(own.id).not.toBe(session.id);
    await call('SELECT * FROM public.join_demo($1)', [session.pairCode.toLowerCase()]);
    expect((await call('SELECT * FROM public.start_demo()'))[0].id).toBe(session.id);
    await expect(call('SELECT * FROM public.join_demo($1)', ['AAAAAAAA'])).rejects.toThrow('not_found');
  });

  const outcome = (run: Step[1], source: DataSource) =>
    run(source).then(
      (value) => ({ value }),
      (error) => ({ error: error instanceof DataSourceError ? error.code : String(error) }),
    );

  it.each(STEPS)('%s', async (_name, run) => {
    const expected = await outcome(run, local);
    expect(await outcome(run, cloud)).toEqual(expected);
    expect('error' in expected).toBe(_name.startsWith('refuse'));
    expect(comparable(await cloud.getSnapshot())).toEqual(comparable(await local.getSnapshot()));
  });
});

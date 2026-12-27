import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../supabase/migrations');

async function createTestDb(): Promise<PGlite> {
  const db = new PGlite({ extensions: { btree_gist } });

  // Emulate Supabase roles and auth.uid()
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN;
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
    LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated;
    GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
  `);

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    await db.exec(sql);
  }

  return db;
}

async function asUser<T>(
  db: PGlite,
  userId: string,
  fn: () => Promise<T>,
): Promise<T> {
  await db.exec(`
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${userId}', true);
  `);
  return fn();
}

describe('Supabase SQL migrations (PGlite local verification)', () => {
  const userA = '11111111-1111-4111-8111-111111111111';
  const userB = '22222222-2222-4222-8222-222222222222';

  it('enforces RLS isolation, server pricing, price-tamper rejection, slot exclusion, and Desktop join/marks/timing', async () => {
    const db = await createTestDb();

    try {
      // 1. User A starts a demo session
      const demoA = await db.transaction(async (tx) => {
        await tx.exec(`
          SET LOCAL ROLE authenticated;
          SELECT set_config('request.jwt.claim.sub', '${userA}', true);
        `);
        const res = await tx.query<{ id: string; pair_code: string; revision: number }>(
          'SELECT id, pair_code, revision FROM public.start_demo()',
        );
        await tx.query('SELECT public.sign_in_staff($1, $2)', [res.rows[0].id, 'owner']);
        return res.rows[0];
      });

      expect(demoA.pair_code).toMatch(/^[A-HJ-KM-NP-TV-Z2-9]{8}$/);

      // 2. User B starts a separate demo session and MUST NOT see User A's bookings
      const userBVisibleFromA = await db.transaction(async (tx) => {
        await tx.exec(`
          SET LOCAL ROLE authenticated;
          SELECT set_config('request.jwt.claim.sub', '${userB}', true);
        `);
        await tx.query('SELECT * FROM public.start_demo()');
        const res = await tx.query<{ cnt: string }>(
          'SELECT count(*)::text AS cnt FROM public.bookings WHERE demo_id = $1',
          [demoA.id],
        );
        return Number(res.rows[0].cnt);
      });
      expect(userBVisibleFromA).toBe(0);

      // 3. Direct INSERT into bookings by authenticated role is forbidden
      await expect(
        db.transaction(async (tx) => {
          await tx.exec(`
            SET LOCAL ROLE authenticated;
            SELECT set_config('request.jwt.claim.sub', '${userA}', true);
          `);
          await tx.query(
            `DELETE FROM public.bookings WHERE demo_id = $1`,
            [demoA.id],
          );
        }),
      ).rejects.toThrow(/permission denied/i);

      // 4. Reject client-supplied price tampering in create_booking
      const futureStart = '2027-01-15T14:00:00.000Z';
      await expect(
        db.transaction(async (tx) => {
          await tx.exec(`
            SET LOCAL ROLE authenticated;
            SELECT set_config('request.jwt.claim.sub', '${userA}', true);
          `);
          await tx.query('SELECT * FROM public.create_booking($1, $2::jsonb)', [
            demoA.id,
            JSON.stringify({
              watch_class: 'chronograph',
              watchmaker_id: 'henrik',
              starts_at: futureStart,
              handoff_mode: 'studio',
              client_name: 'Tamper Test',
              client_phone: '+1 (415) 555-0199',
              watch_brand: 'Aldermoor',
              watch_model: 'Orbit',
              price: 1,
              items: [{ service_id: 'overhaul', zone_id: 'movement' }],
            }),
          ]);
        }),
      ).rejects.toThrow(/client-supplied prices are rejected/i);

      // 5. Server computes exact price ($830) and UTC rollover ends_at (next day 12:35 UTC)
      const created = await db.transaction(async (tx) => {
        await tx.exec(`
          SET LOCAL ROLE authenticated;
          SELECT set_config('request.jwt.claim.sub', '${userA}', true);
        `);
        const res = await tx.query<{
          id: string;
          number: string;
          subtotal: number;
          total: number;
          ends_at: Date;
        }>('SELECT id, number, subtotal, total, ends_at FROM public.create_booking($1, $2::jsonb)', [
          demoA.id,
          JSON.stringify({
            watch_class: 'chronograph',
            watchmaker_id: 'henrik',
            starts_at: futureStart,
            handoff_mode: 'studio',
            client_name: 'Liam Sterling',
            client_phone: '+1 (415) 555-0199',
            watch_brand: 'Aldermoor',
            watch_model: 'Orbit',
            watch_reference: 'AO.4210',
            items: [
              { service_id: 'overhaul', zone_id: 'movement' },
              { service_id: 'pressure_test', zone_id: null },
              { service_id: 'ultrasonic', zone_id: null },
            ],
          }),
        ]);
        return res.rows[0];
      });

      expect(created.number).toBe('CS-1041');
      expect(created.subtotal).toBe(830);
      expect(created.total).toBe(830);
      expect(new Date(created.ends_at).toISOString()).toBe('2027-01-16T12:35:00.000Z');

      // 6. Double-booking same watchmaker overlapping slot triggers slot_taken (btree_gist)
      await expect(
        db.transaction(async (tx) => {
          await tx.exec(`
            SET LOCAL ROLE authenticated;
            SELECT set_config('request.jwt.claim.sub', '${userA}', true);
          `);
          await tx.query('SELECT * FROM public.create_booking($1, $2::jsonb)', [
            demoA.id,
            JSON.stringify({
              watch_class: 'dress',
              watchmaker_id: 'henrik',
              starts_at: '2027-01-15T15:00:00.000Z',
              handoff_mode: 'courier',
              client_name: 'Overlap Client',
              client_phone: '+1 (212) 555-0102',
              watch_brand: 'Delaurine',
              watch_model: 'Carré',
              items: [{ service_id: 'regulation', zone_id: 'movement' }],
            }),
          ]);
        }),
      ).rejects.toThrow(/slot_taken/i);

      // 7. Verify minPrice ($90 -> $95) on regulation + dress & 15% discount on $1,030 -> $876
      const minPriceCheck = await db.transaction(async (tx) => {
        await tx.exec(`
          SET LOCAL ROLE authenticated;
          SELECT set_config('request.jwt.claim.sub', '${userA}', true);
        `);
        const b = await tx.query<{ id: string; total: number }>(
          'SELECT id, total FROM public.create_booking($1, $2::jsonb)',
          [
            demoA.id,
            JSON.stringify({
              watch_class: 'dress',
              watchmaker_id: 'claire',
              starts_at: '2027-01-18T10:00:00.000Z',
              handoff_mode: 'studio',
              client_name: 'MinPrice Client',
              client_phone: '+1 (212) 555-0103',
              watch_brand: 'Delaurine',
              watch_model: 'Carré',
              items: [{ service_id: 'regulation', zone_id: 'movement' }],
            }),
          ],
        );
        return b.rows[0];
      });
      expect(minPriceCheck.total).toBe(95);

      const collectorWithDiscount = await db.transaction(async (tx) => {
        await tx.exec(`
          SET LOCAL ROLE authenticated;
          SELECT set_config('request.jwt.claim.sub', '${userA}', true);
        `);
        const b = await tx.query<{ id: string; subtotal: number }>(
          'SELECT id, subtotal FROM public.create_booking($1, $2::jsonb)',
          [
            demoA.id,
            JSON.stringify({
              watch_class: 'dress',
              watchmaker_id: 'marco',
              starts_at: '2027-01-20T10:00:00.000Z',
              handoff_mode: 'studio',
              client_name: 'Collector Client',
              client_phone: '+1 (212) 555-0104',
              watch_brand: 'Marrowby',
              watch_model: 'Deepwater',
              items: [
                { service_id: 'overhaul', zone_id: 'movement' },
                { service_id: 'crystal_replace', zone_id: 'crystal' },
                { service_id: 'case_polish', zone_id: 'case_bracelet' },
                { service_id: 'dial_restore', zone_id: 'dial' },
                { service_id: 'pressure_test', zone_id: null },
              ],
            }),
          ],
        );
        const updated = await tx.query<{ total: number }>(
          'SELECT total FROM public.update_order($1, 15, NULL, NULL)',
          [b.rows[0].id],
        );
        return { subtotal: b.rows[0].subtotal, total: updated.rows[0].total };
      });
      expect(collectorWithDiscount.subtotal).toBe(1030);
      expect(collectorWithDiscount.total).toBe(876);

      // 8. User B joins User A's demo via 8-char pair_code (Desktop flow) and saves intake marks + timing readings
      const joinedResult = await db.transaction(async (tx) => {
        await tx.exec(`
          SET LOCAL ROLE authenticated;
          SELECT set_config('request.jwt.claim.sub', '${userB}', true);
        `);
        await tx.query('SELECT * FROM public.join_demo($1)', [demoA.pair_code]);
        await tx.query('SELECT public.sign_in_staff($1, $2, $3)', [demoA.id, 'watchmaker', 'henrik']);
        await tx.query('SELECT public.save_intake_marks($1, $2::jsonb)', [
          created.id,
          JSON.stringify([
            { x: 0.42, y: 0.28, kind: 'scratch', note: 'Bezel scuff' },
          ]),
        ]);
        await tx.query('SELECT public.save_timing_readings($1, $2::jsonb)', [
          created.id,
          JSON.stringify([
            { stage: 'before', rate_spd: -14.2, amplitude_deg: 240, beat_error_ms: 1.5, water_atm: 5 },
            { stage: 'after', rate_spd: 0.5, amplitude_deg: 298, beat_error_ms: 0.1, water_atm: 10 },
          ]),
        ]);

        const marks = await tx.query<{ count: string }>(
          'SELECT count(*)::text AS count FROM public.intake_marks WHERE booking_id = $1',
          [created.id],
        );
        const timing = await tx.query<{ count: string }>(
          'SELECT count(*)::text AS count FROM public.timing_readings WHERE booking_id = $1',
          [created.id],
        );
        return {
          marks: Number(marks.rows[0].count),
          timing: Number(timing.rows[0].count),
        };
      });

      expect(joinedResult.marks).toBe(1);
      expect(joinedResult.timing).toBe(2);
    } finally {
      void asUser;
      await db.close();
    }
  }, 60_000);
});

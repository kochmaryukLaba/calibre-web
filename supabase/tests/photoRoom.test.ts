import { afterAll, beforeAll, expect, it } from 'vitest';
import { createDatabase, type TestDatabase } from '../testing/database.ts';

const OWNER = '11111111-1111-4111-8111-111111111111';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(150_000, 7)]).toString('base64');

let pg: TestDatabase;
let orderId: string;

const as = <T>(sql: string, args: unknown[] = []) => pg.query<T>('authenticated', OWNER, sql, args);
const upload = () => as<{ id: string }>(`SELECT public.add_photo($1, 'bench', '', $2) AS id`, [orderId, JPEG]);
const stored = async () =>
  Number((await pg.db.query<{ n: string }>('SELECT private.stored_photo_bytes() AS n')).rows[0].n);

beforeAll(async () => {
  pg = await createDatabase();
  const [{ id: demoId }] = await as<{ id: string }>('SELECT id FROM public.start_demo()');
  await as(`SELECT public.sign_in_staff($1, 'owner', NULL)`, [demoId]);
  orderId = (
    await as<{ id: string }>(`SELECT id FROM public.bookings WHERE demo_id = $1 AND number = 'CS-1037'`, [demoId])
  )[0].id;
});
afterAll(() => pg.close());

it('a deleted photo gives its room back at once', async () => {
  // Demo pictures ship with the site and take no room
  expect(await stored()).toBe(0);
  const [{ id }] = await upload();
  expect(await stored()).toBe(150_003);
  await as('SELECT public.remove_photo($1)', [id]);
  expect(await stored()).toBe(0);
});

it('uploads stop at the limit and go on when there is room again', async () => {
  const pretend = (megabytes: number) =>
    pg.db.exec(`CREATE OR REPLACE FUNCTION private.stored_photo_bytes() RETURNS bigint
      LANGUAGE sql STABLE SET search_path = '' AS 'SELECT ${megabytes * 1024 * 1024 + 1}::bigint'`);
  await pretend(200);
  await expect(upload()).rejects.toThrow(/no room/);
  await pretend(199);
  await expect(upload()).resolves.toHaveLength(1);
});

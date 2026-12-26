import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';

const migrations = new URL('../migrations/', import.meta.url);

export type Role = 'anon' | 'authenticated' | 'service_role';

/** An in-process Postgres with every migration applied and the roles Supabase provides. */
export async function createDatabase() {
  const db = new PGlite({ extensions: { btree_gist } });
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
  for (const file of fs.readdirSync(migrations).sort()) {
    await db.exec(fs.readFileSync(new URL(file, migrations), 'utf8'));
  }

  /** Runs one statement the way PostgREST does: own transaction, limited role, user id from the token. */
  const query = <T>(role: Role, user: string | null, sql: string, args: unknown[] = []) =>
    db.transaction(async (tx) => {
      await tx.exec(`SET LOCAL ROLE ${role}`);
      await tx.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [user ?? '']);
      return (await tx.query<T>(sql, args)).rows;
    });

  return { db, query, close: () => db.close() };
}

export type TestDatabase = Awaited<ReturnType<typeof createDatabase>>;

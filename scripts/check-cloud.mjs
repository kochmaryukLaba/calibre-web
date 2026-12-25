/**
 * Live cloud verification script for Stage 5 (npm run check:cloud).
 * Requires VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in web/.env.local (or env).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvLocal();

const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!url || !key) {
  console.error(
    'Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY. Set them in web/.env.local first.',
  );
  process.exit(1);
}

const makeClient = () =>
  createClient(url, key, { auth: { persistSession: false } });

async function main() {
  const clientA = makeClient();
  const clientB = makeClient();

  const authA = await clientA.auth.signInAnonymously();
  if (authA.error) throw authA.error;
  const authB = await clientB.auth.signInAnonymously();
  if (authB.error) throw authB.error;

  const { data: demoA, error: errA } = await clientA.rpc('start_demo').single();
  if (errA || !demoA) throw errA ?? new Error('start_demo A failed');

  const { data: demoB, error: errB } = await clientB.rpc('start_demo').single();
  if (errB || !demoB) throw errB ?? new Error('start_demo B failed');

  // 1. Isolation check
  const { data: leaked } = await clientB
    .from('bookings')
    .select('id')
    .eq('demo_id', demoA.id);
  if ((leaked ?? []).length !== 0) {
    throw new Error('RLS isolation failed: Session B saw Session A bookings');
  }
  console.log('PASS: RLS isolation between two anonymous sessions');

  // 2. Price tamper check
  const futureStart = new Date(Date.now() + 5 * 86_400_000);
  futureStart.setUTCHours(14, 0, 0, 0);
  const { error: tamperErr } = await clientA.rpc('create_booking', {
    p_demo_id: demoA.id,
    p_payload: {
      watch_class: 'chronograph',
      watchmaker_id: 'henrik',
      starts_at: futureStart.toISOString(),
      handoff_mode: 'studio',
      client_name: 'Tamper Check',
      client_phone: '+1 (415) 555-0199',
      watch_brand: 'Omega',
      watch_model: 'Speedmaster',
      price: 1,
      items: [{ service_id: 'overhaul', zone_id: 'movement' }],
    },
  });
  if (!tamperErr) throw new Error('Expected price tamper to be rejected');
  console.log('PASS: Server rejects client-supplied price');

  // 3. Valid booking + slot race check
  const { data: created, error: createErr } = await clientA
    .rpc('create_booking', {
      p_demo_id: demoA.id,
      p_payload: {
        watch_class: 'chronograph',
        watchmaker_id: 'henrik',
        starts_at: futureStart.toISOString(),
        handoff_mode: 'studio',
        client_name: 'Cloud Check',
        client_phone: '+1 (415) 555-0198',
        watch_brand: 'Omega',
        watch_model: 'Speedmaster',
        items: [
          { service_id: 'overhaul', zone_id: 'movement' },
          { service_id: 'pressure_test', zone_id: null },
          { service_id: 'ultrasonic', zone_id: null },
        ],
      },
    })
    .single();
  if (createErr || !created || created.total !== 830) {
    throw createErr ?? new Error('Unexpected booking total');
  }
  console.log(`PASS: Server booking created (${created.number}, $${created.total})`);

  const { error: raceErr } = await clientA.rpc('create_booking', {
    p_demo_id: demoA.id,
    p_payload: {
      watch_class: 'dress',
      watchmaker_id: 'henrik',
      starts_at: futureStart.toISOString(),
      handoff_mode: 'studio',
      client_name: 'Race Check',
      client_phone: '+1 (415) 555-0197',
      watch_brand: 'Cartier',
      watch_model: 'Tank',
      items: [{ service_id: 'regulation', zone_id: 'movement' }],
    },
  });
  if (!raceErr || !raceErr.message.includes('slot_taken')) {
    throw new Error('Expected overlapping slot to fail with slot_taken');
  }
  console.log('PASS: btree_gist exclusion prevents double-booking');

  console.log('All cloud checks passed!');
}

main().catch((err) => {
  console.error('check:cloud FAILED:', err);
  process.exit(1);
});

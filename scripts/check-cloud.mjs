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
  // Beyond the demo orders, which fill the coming two weeks
  const futureStart = new Date(Date.now() + 30 * 86_400_000);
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
      watch_brand: 'Aldermoor',
      watch_model: 'Orbit',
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
        watch_brand: 'Aldermoor',
        watch_model: 'Orbit',
        watch_finish: 'chrono_salmon',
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
      watch_brand: 'Delaurine',
      watch_model: 'Carré',
      items: [{ service_id: 'regulation', zone_id: 'movement' }],
    },
  });
  if (!raceErr || !raceErr.message.includes('slot_taken')) {
    throw new Error('Expected overlapping slot to fail with slot_taken');
  }
  console.log('PASS: btree_gist exclusion prevents double-booking');

  // 4. Eight requests for one free slot at the same moment
  const rushStart = new Date(futureStart.getTime() + 7 * 86_400_000);
  const rush = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      clientA.rpc('create_booking', {
        p_demo_id: demoA.id,
        p_payload: {
          watch_class: 'dress',
          watchmaker_id: 'claire',
          starts_at: rushStart.toISOString(),
          handoff_mode: 'studio',
          client_name: `Parallel Check ${i + 1}`,
          client_phone: `+1 (415) 555-011${i}`,
          watch_brand: 'Delaurine',
          watch_model: 'Slim',
          items: [{ service_id: 'regulation', zone_id: 'movement' }],
        },
      }),
    ),
  );
  const won = rush.filter((r) => !r.error).length;
  const taken = rush.filter((r) => r.error?.message.includes('slot_taken')).length;
  if (won !== 1 || taken !== 7) {
    throw new Error(
      `Parallel bookings: ${won} accepted, ${taken} refused; ${rush.map((r) => r.error?.message ?? 'ok').join(' | ')}`,
    );
  }
  console.log('PASS: One of eight parallel bookings wins the slot');

  const { data: watch } = await clientA.from('watches').select('finish').eq('id', created.watch_id).single();
  if (watch?.finish !== 'chrono_salmon') {
    throw new Error('The order did not keep the watch finish');
  }
  console.log('PASS: The order keeps the watch finish');

  // Roles: a client cannot run the workshop, a watchmaker works with their own orders only
  const signIn = async (role, watchmakerId = null) => {
    const { error } = await clientA.rpc('sign_in_staff', {
      p_demo_id: demoA.id,
      p_role: role,
      p_watchmaker_id: watchmakerId,
    });
    if (error) throw error;
  };
  const start = () => clientA.rpc('set_status', { p_booking_id: created.id, p_status: 'diagnostics' });
  const addPhoto = () =>
    clientA.rpc('add_photo', {
      p_booking_id: created.id,
      p_stage: 'intake',
      p_caption: 'Cloud check',
      p_image: `/9j/${'A'.repeat(200)}`,
    });
  const refused = [await start(), await addPhoto()];
  await signIn('watchmaker', 'claire');
  refused.push(await start(), await addPhoto());
  if (refused.some(({ error }) => !error?.message.includes('forbidden'))) {
    throw new Error('SECURITY FAILURE: a role did more than it may');
  }
  await signIn('reception');
  const { data: photoId, error: photoErr } = await addPhoto();
  if (photoErr) throw photoErr;
  const { data: picture } = await clientA.rpc('get_photo', { p_photo_id: photoId });
  const { data: stolen } = await clientB.rpc('get_photo', { p_photo_id: photoId });
  if (picture !== `/9j/${'A'.repeat(200)}` || stolen !== null) {
    throw new Error('A photo is lost or visible to a stranger');
  }
  console.log('PASS: Roles are enforced, a photo is stored and private to its session');

  // The workshop hands the order to another watchmaker at another time
  const { data: moved, error: moveErr } = await clientA
    .rpc('move_order', {
      p_booking_id: created.id,
      p_starts_at: new Date(futureStart.getTime() + 86_400_000).toISOString(),
      p_watchmaker_id: 'marco',
    })
    .single();
  if (moveErr || moved?.watchmaker_id !== 'marco') {
    throw moveErr ?? new Error('Order was not moved');
  }
  const { error: strangerErr } = await clientB.rpc('move_order', {
    p_booking_id: created.id,
    p_starts_at: futureStart.toISOString(),
    p_watchmaker_id: 'henrik',
  });
  if (!strangerErr?.message.includes('not_found')) {
    throw new Error('Expected a stranger to be refused');
  }
  console.log('PASS: Workshop moves an order, a stranger cannot');

  // 5. A second device joins by code and hears about changes
  const { error: joinErr } = await clientB.rpc('join_demo', {
    p_pair_code: demoA.pair_code,
  });
  if (joinErr) throw joinErr;
  let changedAt = 0;
  const heard = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('No realtime update in 15 s')), 15_000);
    clientB
      .channel('check')
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'demos', filter: `id=eq.${demoA.id}` },
        () => {
          clearTimeout(timer);
          resolve(Date.now() - changedAt);
        },
      )
      .on('system', {}, (message) => {
        if (message.status !== 'ok' || changedAt) return;
        changedAt = Date.now();
        void clientA
          .rpc('set_status', { p_booking_id: created.id, p_status: 'diagnostics' })
          .then(({ error }) => error && reject(error));
      })
      .subscribe();
  });
  console.log(`PASS: Second device notified in ${await heard} ms`);
  await clientB.removeAllChannels();

  console.log('All cloud checks passed!');
}

main().catch((err) => {
  console.error('check:cloud FAILED:', err);
  process.exit(1);
});

-- Calibre Studio — Migration 10: the cloud demo starts with the same orders as the local one
-- The list mirrors SEED_SPECS in src/data/seed.ts; supabase/tests/contract.test.ts compares the two.

CREATE OR REPLACE FUNCTION private.seed_demo_visits(p_demo_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today timestamptz := (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC');
  v_spec jsonb;
  v_client uuid;
  v_watch uuid;
  v_booking uuid;
  v_start timestamptz;
  v_subtotal integer;
  v_minutes integer;
  v_specs CONSTANT jsonb := $specs$[
    {"number":"CS-1035","client":"Arthur Pendelton","phone":"+1 (415) 555-0142","brand":"Aldermoor","model":"Orbit Chronograph","reference":"AO.4210.01","serial":"DX-7741 2905","class":"chronograph","watchmaker":"henrik","handoff":"studio","day":0,"hour":10,"status":"in_service","discount":0,"delivered_day":null,"notes":"Chronograph reset slightly off-center; client prefers original unpolished bevels.","items":[{"service_id":"overhaul","zone_id":"movement"},{"service_id":"pressure_test","zone_id":null},{"service_id":"ultrasonic","zone_id":null}],"marks":[{"x":0.24,"y":0.31,"kind":"scratch","note":"Hairline mark near 11 o-clock crystal edge"},{"x":0.38,"y":0.62,"kind":"dent","note":"Light ding on lower right lug"}],"timing":[{"stage":"before","rate":-18.4,"amplitude":232,"beat":1.8,"water":5}],"proposal":{"service_id":"crystal_replace","zone_id":"crystal","note":"With the bezel off, the hairline at 11 o’clock turns out to reach the gasket seat. The watch will not hold 10 ATM until the crystal is replaced."}},
    {"number":"CS-1036","client":"Elena Rostova","phone":"+1 (212) 555-0188","brand":"Vaurelle","model":"Slimline Thirty-Eight","reference":"VS-3801","serial":"DX-3108 6642","class":"dress","watchmaker":"claire","handoff":"courier","day":0,"hour":11,"status":"timing_test","discount":10,"delivered_day":null,"notes":"Running 5-position chronometer stability check overnight.","items":[{"service_id":"overhaul","zone_id":"movement"},{"service_id":"dial_restore","zone_id":"dial"}],"marks":[],"timing":[{"stage":"before","rate":-11.2,"amplitude":248,"beat":1.1,"water":3},{"stage":"after","rate":0.6,"amplitude":296,"beat":0.1,"water":5}],"proposal":null},
    {"number":"CS-1037","client":"Marcus Vance","phone":"+1 (312) 555-0194","brand":"Corwick","model":"Harbour 39","reference":"CH-3901N","serial":"DX-5526 0917","class":"diver","watchmaker":"kenji","handoff":"studio","day":1,"hour":10,"status":"diagnostics","discount":0,"delivered_day":null,"notes":"Bezel action feels gritty after saltwater dive; inspect click spring.","items":[{"service_id":"bezel_service","zone_id":"bezel"},{"service_id":"pressure_test","zone_id":null},{"service_id":"ultrasonic","zone_id":null}],"marks":[{"x":0.31,"y":0.22,"kind":"scratch","note":"Bezel insert scuff at 12 pip"}],"timing":[],"proposal":null},
    {"number":"CS-1038","client":"Nadia Al-Mansoor","phone":"+1 (646) 555-0123","brand":"Hoshimura","model":"Winter Field","reference":"HW-211","serial":"","class":"dress","watchmaker":"marco","handoff":"studio","day":1,"hour":13,"status":"received","discount":0,"delivered_day":null,"notes":"Light mirror-polish touch-up on bezel and bracelet clasp.","items":[{"service_id":"case_polish","zone_id":"case_bracelet"},{"service_id":"ultrasonic","zone_id":null}],"marks":[],"timing":[],"proposal":null},
    {"number":"CS-1039","client":"David Chen","phone":"+1 (206) 555-0177","brand":"Marrowby","model":"Deepwater Date","reference":"MD-4120","serial":"DX-6647 1130","class":"diver","watchmaker":"kenji","handoff":"studio","day":2,"hour":11,"status":"ready","discount":0,"delivered_day":null,"notes":"Passed 10 ATM wet/dry test. Ready for client pickup.","items":[{"service_id":"regulation","zone_id":"movement"},{"service_id":"pressure_test","zone_id":null},{"service_id":"ultrasonic","zone_id":null}],"marks":[],"timing":[{"stage":"before","rate":9.4,"amplitude":262,"beat":0.7,"water":10},{"stage":"after","rate":0.4,"amplitude":301,"beat":0.1,"water":10}],"proposal":null},
    {"number":"CS-1040","client":"Sofia Lindqvist","phone":"+1 (617) 555-0156","brand":"Kestrane","model":"Meridian Chronograph","reference":"KM.3600","serial":"","class":"chronograph","watchmaker":"henrik","handoff":"courier","day":3,"hour":10,"status":"received","discount":5,"delivered_day":null,"notes":"Insured courier scheduled; client requested sapphire crystal swap.","items":[{"service_id":"crystal_replace","zone_id":"crystal"},{"service_id":"regulation","zone_id":"movement"}],"marks":[],"timing":[],"proposal":null},
    {"number":"CS-1030","client":"Arthur Pendelton","phone":"+1 (415) 555-0142","brand":"Delaurine","model":"Carré Louis","reference":"DC-0011","serial":"","class":"dress","watchmaker":"claire","handoff":"studio","day":-22,"hour":10,"status":"delivered","discount":0,"delivered_day":-20,"notes":"Delivered in velvet travel pouch.","items":[{"service_id":"overhaul","zone_id":"movement"},{"service_id":"pressure_test","zone_id":null},{"service_id":"ultrasonic","zone_id":null}],"marks":[],"timing":[],"proposal":null},
    {"number":"CS-1031","client":"Lucas Meyer","phone":"+1 (305) 555-0131","brand":"Brisane","model":"Abyssal Automatic","reference":"BA-5015","serial":"DX-2093 4418","class":"diver","watchmaker":"henrik","handoff":"studio","day":-15,"hour":10,"status":"delivered","discount":10,"delivered_day":-13,"notes":"Full collector restoration completed.","items":[{"service_id":"overhaul","zone_id":"movement"},{"service_id":"crystal_replace","zone_id":"crystal"},{"service_id":"case_polish","zone_id":"case_bracelet"},{"service_id":"dial_restore","zone_id":"dial"},{"service_id":"pressure_test","zone_id":null}],"marks":[],"timing":[{"stage":"before","rate":-14.7,"amplitude":238,"beat":1.4,"water":3},{"stage":"after","rate":0.9,"amplitude":298,"beat":0.1,"water":30}],"proposal":null},
    {"number":"CS-1032","client":"Hannah Brooks","phone":"+1 (512) 555-0165","brand":"Rheinfelt","model":"Navigator Chronograph","reference":"RN-3716","serial":"DX-8815 0263","class":"chronograph","watchmaker":"marco","handoff":"courier","day":-8,"hour":11,"status":"delivered","discount":0,"delivered_day":-6,"notes":"Returned via insured express courier.","items":[{"service_id":"overhaul","zone_id":"movement"},{"service_id":"pressure_test","zone_id":null},{"service_id":"ultrasonic","zone_id":null}],"marks":[],"timing":[{"stage":"before","rate":-9.6,"amplitude":251,"beat":1.2,"water":5},{"stage":"after","rate":1.2,"amplitude":294,"beat":0.2,"water":10}],"proposal":null},
    {"number":"CS-1033","client":"Elena Rostova","phone":"+1 (212) 555-0188","brand":"Estmere","model":"Classic Sector","reference":"ES-2828","serial":"","class":"dress","watchmaker":"kenji","handoff":"studio","day":-3,"hour":12,"status":"delivered","discount":0,"delivered_day":-2,"notes":"Demagnetized and regulated to +0.8 s/day.","items":[{"service_id":"regulation","zone_id":"movement"},{"service_id":"pressure_test","zone_id":null},{"service_id":"ultrasonic","zone_id":null}],"marks":[],"timing":[{"stage":"before","rate":16.3,"amplitude":262,"beat":0.8,"water":3},{"stage":"after","rate":0.8,"amplitude":288,"beat":0.2,"water":5}],"proposal":null},
    {"number":"CS-0412","client":"Arthur Pendelton","phone":"+1 (415) 555-0142","brand":"Aldermoor","model":"Orbit Chronograph","reference":"AO.4210.01","serial":"DX-7741 2905","class":"chronograph","watchmaker":"henrik","handoff":"studio","day":-1840,"hour":10,"status":"delivered","discount":0,"delivered_day":-1836,"notes":"First full service. Mainspring and gaskets replaced.","items":[{"service_id":"overhaul","zone_id":"movement"},{"service_id":"pressure_test","zone_id":null},{"service_id":"ultrasonic","zone_id":null}],"marks":[],"timing":[{"stage":"before","rate":-24.6,"amplitude":218,"beat":2.1,"water":3},{"stage":"after","rate":1.4,"amplitude":302,"beat":0.1,"water":10}],"proposal":null},
    {"number":"CS-0768","client":"Arthur Pendelton","phone":"+1 (415) 555-0142","brand":"Aldermoor","model":"Orbit Chronograph","reference":"AO.4210.01","serial":"DX-7741 2905","class":"chronograph","watchmaker":"henrik","handoff":"studio","day":-760,"hour":10,"status":"delivered","discount":0,"delivered_day":-759,"notes":"Magnetised by a phone case. Regulated in five positions.","items":[{"service_id":"regulation","zone_id":"movement"},{"service_id":"pressure_test","zone_id":null}],"marks":[],"timing":[{"stage":"before","rate":-9.8,"amplitude":264,"beat":0.9,"water":8},{"stage":"after","rate":0.8,"amplitude":291,"beat":0.2,"water":10}],"proposal":null},
    {"number":"CS-1034","client":"Marcus Vance","phone":"+1 (312) 555-0194","brand":"Corwick","model":"Harbour 39","reference":"CH-3901N","serial":"DX-5526 0917","class":"diver","watchmaker":"marco","handoff":"studio","day":-5,"hour":14,"status":"cancelled","discount":0,"delivered_day":null,"notes":"Rescheduled by client.","items":[{"service_id":"ultrasonic","zone_id":null}],"marks":[],"timing":[],"proposal":null}
  ]$specs$::jsonb;
BEGIN
  FOR v_spec IN SELECT value FROM jsonb_array_elements(v_specs) LOOP
    SELECT id INTO v_client FROM public.clients
    WHERE demo_id = p_demo_id AND name = v_spec->>'client';
    IF NOT FOUND THEN
      INSERT INTO public.clients (demo_id, name, phone)
      VALUES (p_demo_id, v_spec->>'client', v_spec->>'phone') RETURNING id INTO v_client;
    END IF;

    SELECT id INTO v_watch FROM public.watches
    WHERE client_id = v_client AND brand = v_spec->>'brand' AND model = v_spec->>'model';
    IF NOT FOUND THEN
      INSERT INTO public.watches (demo_id, client_id, brand, model, reference, serial, watch_class)
      VALUES (p_demo_id, v_client, v_spec->>'brand', v_spec->>'model', v_spec->>'reference',
        v_spec->>'serial', v_spec->>'class')
      RETURNING id INTO v_watch;
    END IF;

    SELECT sum(price), sum(minutes) INTO v_subtotal, v_minutes
    FROM private.price_items(v_spec->>'class', v_spec->'items');
    v_start := v_today + make_interval(days => (v_spec->>'day')::integer, hours => (v_spec->>'hour')::integer);

    INSERT INTO public.bookings (
      demo_id, number, client_id, watch_id, watchmaker_id, handoff_mode,
      starts_at, ends_at, status, discount_pct, subtotal, notes, created_at, delivered_at
    ) VALUES (
      p_demo_id, v_spec->>'number', v_client, v_watch, v_spec->>'watchmaker', v_spec->>'handoff',
      v_start, private.compute_ends_at(v_start, v_minutes), v_spec->>'status',
      (v_spec->>'discount')::integer, v_subtotal, v_spec->>'notes',
      LEAST(v_today + make_interval(days => (v_spec->>'day')::integer - 1, hours => 11), now()),
      v_today + make_interval(days => (v_spec->>'delivered_day')::integer, hours => 16)
    ) RETURNING id INTO v_booking;

    INSERT INTO public.booking_items (demo_id, booking_id, service_id, zone_id, service_name, price, minutes)
    SELECT p_demo_id, v_booking, p.service_id, p.zone_id, p.service_name, p.price, p.minutes
    FROM private.price_items(v_spec->>'class', v_spec->'items') p;

    INSERT INTO public.intake_marks (demo_id, booking_id, x, y, kind, note)
    SELECT p_demo_id, v_booking, m.x, m.y, m.kind, m.note
    FROM jsonb_to_recordset(v_spec->'marks') AS m(x numeric, y numeric, kind text, note text);

    INSERT INTO public.timing_readings (
      demo_id, booking_id, stage, rate_spd, amplitude_deg, beat_error_ms, water_atm, measured_at
    )
    SELECT p_demo_id, v_booking, t.stage, t.rate, t.amplitude, t.beat, t.water,
      v_start + CASE t.stage WHEN 'before' THEN interval '30 minutes' ELSE interval '2 hours' END
    FROM jsonb_to_recordset(v_spec->'timing')
      AS t(stage text, rate numeric, amplitude integer, beat numeric, water integer);

    IF jsonb_typeof(v_spec->'proposal') = 'object' THEN
      INSERT INTO public.work_requests (
        demo_id, booking_id, service_id, zone_id, service_name, price, minutes, note
      )
      SELECT p_demo_id, v_booking, p.service_id, p.zone_id, p.service_name, p.price, p.minutes,
        v_spec->'proposal'->>'note'
      FROM private.price_items(v_spec->>'class', jsonb_build_array((v_spec->'proposal') - 'note'::text)) p;
    END IF;
  END LOOP;
END;
$$;

DROP FUNCTION private.seed_demo_requests(uuid);
DROP FUNCTION private.seed_demo_orders(uuid);

-- The row alias used to be "x", which in intake_marks is a column: marks arrived as bare numbers
CREATE OR REPLACE FUNCTION public.get_snapshot(p_demo_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'demo', to_jsonb(d),
    'clients', (SELECT COALESCE(jsonb_agg(to_jsonb(r.*)), '[]') FROM public.clients r WHERE r.demo_id = d.id),
    'watches', (SELECT COALESCE(jsonb_agg(to_jsonb(r.*)), '[]') FROM public.watches r WHERE r.demo_id = d.id),
    'bookings', (SELECT COALESCE(jsonb_agg(to_jsonb(r.*)), '[]') FROM public.bookings r WHERE r.demo_id = d.id),
    'booking_items', (SELECT COALESCE(jsonb_agg(to_jsonb(r.*)), '[]') FROM public.booking_items r WHERE r.demo_id = d.id),
    'intake_marks', (SELECT COALESCE(jsonb_agg(to_jsonb(r.*)), '[]') FROM public.intake_marks r WHERE r.demo_id = d.id),
    'timing_readings', (SELECT COALESCE(jsonb_agg(to_jsonb(r.*)), '[]') FROM public.timing_readings r WHERE r.demo_id = d.id),
    'work_requests', (SELECT COALESCE(jsonb_agg(to_jsonb(r.*)), '[]') FROM public.work_requests r WHERE r.demo_id = d.id),
    'order_events', (SELECT COALESCE(jsonb_agg(to_jsonb(r.*) ORDER BY r.id), '[]') FROM public.order_events r WHERE r.demo_id = d.id)
  )
  FROM public.demos d WHERE d.id = p_demo_id;
$$;

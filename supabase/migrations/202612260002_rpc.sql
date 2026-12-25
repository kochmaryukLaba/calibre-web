-- Calibre Studio — Migration 2: Integer Pricing Helpers, Seeds & SECURITY DEFINER RPCs

-- =============================================================================
-- 1. PRIVATE HELPERS (Pair Code, Pure Integer Math, UTC Working Hours, Seeding)
-- =============================================================================
CREATE OR REPLACE FUNCTION private.generate_pair_code()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  alphabet CONSTANT text := 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
  raw_bytes bytea;
  result text := '';
  i integer;
BEGIN
  -- Postgres core gen_random_uuid() uses OS CSPRNG (works in Supabase & PGlite without pgcrypto)
  raw_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  FOR i IN 0..7 LOOP
    result := result || substr(alphabet, (get_byte(raw_bytes, i) % length(alphabet)) + 1, 1);
  END LOOP;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION private.calc_work(
  p_base integer,
  p_caliber_factor integer,
  p_zone_complexity integer
)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT (floor(((p_base * p_caliber_factor * p_zone_complexity + 25000)::numeric) / 50000)::integer) * 5;
$$;

CREATE OR REPLACE FUNCTION private.compute_ends_at(
  p_starts_at timestamptz,
  p_minutes integer
)
RETURNS timestamptz
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  open_min CONSTANT integer := 600;   -- 10:00 UTC
  close_min CONSTANT integer := 1140; -- 19:00 UTC
  utc_ts timestamp;
  day_date date;
  cur_min integer;
  remaining integer := p_minutes;
  avail_today integer;
BEGIN
  IF p_minutes <= 0 THEN
    RETURN p_starts_at;
  END IF;

  utc_ts := p_starts_at AT TIME ZONE 'UTC';
  day_date := utc_ts::date;
  cur_min := extract(hour FROM utc_ts)::integer * 60 + extract(minute FROM utc_ts)::integer;

  IF cur_min < open_min THEN
    cur_min := open_min;
  ELSIF cur_min >= close_min THEN
    day_date := day_date + 1;
    cur_min := open_min;
  END IF;

  WHILE remaining > 0 LOOP
    avail_today := close_min - cur_min;
    IF remaining <= avail_today THEN
      cur_min := cur_min + remaining;
      remaining := 0;
    ELSE
      remaining := remaining - avail_today;
      day_date := day_date + 1;
      cur_min := open_min;
    END IF;
  END LOOP;

  RETURN ((day_date::timestamp + make_interval(mins => cur_min)) AT TIME ZONE 'UTC');
END;
$$;

CREATE OR REPLACE FUNCTION private.can_transition_status(p_from text, p_to text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_from = p_to THEN true
    WHEN p_from = 'cancelled' THEN false
    WHEN p_to = 'cancelled' THEN p_from IN ('received', 'diagnostics', 'in_service')
    ELSE p_from IN ('received', 'diagnostics', 'in_service', 'timing_test', 'ready', 'delivered')
     AND p_to IN ('received', 'diagnostics', 'in_service', 'timing_test', 'ready', 'delivered')
  END;
$$;

CREATE OR REPLACE FUNCTION private.seed_demo(p_demo_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  today_utc timestamptz := (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC');
  c1 uuid; c2 uuid; c3 uuid; c4 uuid;
  w1 uuid; w2 uuid; w3 uuid; w4 uuid;
  b1 uuid; b2 uuid; b3 uuid; b4 uuid;
BEGIN
  -- Clients
  INSERT INTO public.clients (demo_id, name, phone)
    VALUES (p_demo_id, 'Arthur Pendelton', '+1 (415) 555-0142') RETURNING id INTO c1;
  INSERT INTO public.clients (demo_id, name, phone)
    VALUES (p_demo_id, 'Elena Rostova', '+1 (212) 555-0188') RETURNING id INTO c2;
  INSERT INTO public.clients (demo_id, name, phone)
    VALUES (p_demo_id, 'Marcus Vance', '+1 (312) 555-0194') RETURNING id INTO c3;
  INSERT INTO public.clients (demo_id, name, phone)
    VALUES (p_demo_id, 'Lucas Meyer', '+1 (305) 555-0131') RETURNING id INTO c4;

  -- Watches
  INSERT INTO public.watches (demo_id, client_id, brand, model, reference, watch_class)
    VALUES (p_demo_id, c1, 'Omega', 'Speedmaster Professional', '310.30.42.50.01.001', 'chronograph') RETURNING id INTO w1;
  INSERT INTO public.watches (demo_id, client_id, brand, model, reference, watch_class)
    VALUES (p_demo_id, c2, 'Jaeger-LeCoultre', 'Master Ultra Thin', 'Q1368430', 'dress') RETURNING id INTO w2;
  INSERT INTO public.watches (demo_id, client_id, brand, model, reference, watch_class)
    VALUES (p_demo_id, c3, 'Tudor', 'Black Bay 58', 'M79030N-0001', 'diver') RETURNING id INTO w3;
  INSERT INTO public.watches (demo_id, client_id, brand, model, reference, watch_class)
    VALUES (p_demo_id, c4, 'Blancpain', 'Fifty Fathoms Automatique', '5015-1130-52A', 'diver') RETURNING id INTO w4;

  -- Booking 1: Active Chronograph Overhaul ($830, 455 min)
  INSERT INTO public.bookings (
    demo_id, number, client_id, watch_id, watchmaker_id, handoff_mode,
    starts_at, ends_at, status, discount_pct, subtotal, notes
  ) VALUES (
    p_demo_id, 'CS-1035', c1, w1, 'henrik', 'studio',
    today_utc + interval '10 hours',
    private.compute_ends_at(today_utc + interval '10 hours', 455),
    'in_service', 0, 830,
    'Chronograph reset slightly off-center; preserve original bevels.'
  ) RETURNING id INTO b1;

  INSERT INTO public.booking_items (demo_id, booking_id, service_id, zone_id, service_name, price, minutes) VALUES
    (p_demo_id, b1, 'overhaul', 'movement', 'Full Mechanical Overhaul', 610, 350),
    (p_demo_id, b1, 'pressure_test', NULL, 'Gaskets & 10 ATM Pressure Test', 125, 60),
    (p_demo_id, b1, 'ultrasonic', NULL, 'Ultrasonic Case & Bracelet Wash', 95, 45);

  INSERT INTO public.intake_marks (demo_id, booking_id, x, y, kind, note) VALUES
    (p_demo_id, b1, 0.24, 0.31, 'scratch', 'Hairline mark near 11 o-clock crystal edge'),
    (p_demo_id, b1, 0.38, 0.62, 'dent', 'Light ding on lower right lug');

  INSERT INTO public.timing_readings (demo_id, booking_id, stage, rate_spd, amplitude_deg, beat_error_ms, water_atm) VALUES
    (p_demo_id, b1, 'before', -18.4, 232, 1.8, 5);

  -- Booking 2: Timing Test Dress ($595 subtotal, 10% discount -> $536)
  INSERT INTO public.bookings (
    demo_id, number, client_id, watch_id, watchmaker_id, handoff_mode,
    starts_at, ends_at, status, discount_pct, subtotal, notes
  ) VALUES (
    p_demo_id, 'CS-1036', c2, w2, 'claire', 'courier',
    today_utc + interval '11 hours',
    private.compute_ends_at(today_utc + interval '11 hours', 340),
    'timing_test', 10, 595,
    'Running 5-position chronometer stability check overnight.'
  ) RETURNING id INTO b2;

  INSERT INTO public.booking_items (demo_id, booking_id, service_id, zone_id, service_name, price, minutes) VALUES
    (p_demo_id, b2, 'overhaul', 'movement', 'Full Mechanical Overhaul', 420, 240),
    (p_demo_id, b2, 'dial_restore', 'dial', 'Dial Cleaning & Lume Relume', 175, 100);

  INSERT INTO public.timing_readings (demo_id, booking_id, stage, rate_spd, amplitude_deg, beat_error_ms, water_atm) VALUES
    (p_demo_id, b2, 'before', -11.2, 248, 1.1, 3),
    (p_demo_id, b2, 'after', 0.6, 296, 0.1, 5);

  -- Booking 3: Diagnostics Diver ($340, 155 min)
  INSERT INTO public.bookings (
    demo_id, number, client_id, watch_id, watchmaker_id, handoff_mode,
    starts_at, ends_at, status, discount_pct, subtotal, notes
  ) VALUES (
    p_demo_id, 'CS-1037', c3, w3, 'kenji', 'studio',
    today_utc + interval '1 day 10 hours',
    private.compute_ends_at(today_utc + interval '1 day 10 hours', 155),
    'diagnostics', 0, 340,
    'Bezel action feels gritty after saltwater dive.'
  ) RETURNING id INTO b3;

  INSERT INTO public.booking_items (demo_id, booking_id, service_id, zone_id, service_name, price, minutes) VALUES
    (p_demo_id, b3, 'bezel_service', 'bezel', 'Bezel & Crown Service', 160, 65),
    (p_demo_id, b3, 'pressure_test', NULL, 'Gaskets & 10 ATM Pressure Test', 100, 50),
    (p_demo_id, b3, 'ultrasonic', NULL, 'Ultrasonic Case & Bracelet Wash', 80, 40);

  -- Booking 4: Delivered Diver ($685, 375 min) within last 30 days
  INSERT INTO public.bookings (
    demo_id, number, client_id, watch_id, watchmaker_id, handoff_mode,
    starts_at, ends_at, status, discount_pct, subtotal, notes, delivered_at
  ) VALUES (
    p_demo_id, 'CS-1031', c4, w4, 'henrik', 'studio',
    today_utc - interval '10 days' + interval '10 hours',
    private.compute_ends_at(today_utc - interval '10 days' + interval '10 hours', 375),
    'delivered', 0, 685,
    'Completed full overhaul & 10 ATM wet test.',
    today_utc - interval '8 days' + interval '16 hours'
  ) RETURNING id INTO b4;

  INSERT INTO public.booking_items (demo_id, booking_id, service_id, zone_id, service_name, price, minutes) VALUES
    (p_demo_id, b4, 'overhaul', 'movement', 'Full Mechanical Overhaul', 505, 290),
    (p_demo_id, b4, 'pressure_test', NULL, 'Gaskets & 10 ATM Pressure Test', 100, 50),
    (p_demo_id, b4, 'ultrasonic', NULL, 'Ultrasonic Case & Bracelet Wash', 80, 35);
END;
$$;

-- =============================================================================
-- 2. PUBLIC SECURITY DEFINER RPCs (authenticated only)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.start_demo()
RETURNS public.demos
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_demo public.demos;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'validation: authentication required';
  END IF;

  SELECT d.* INTO v_demo
  FROM public.demos d
  JOIN private.demo_members m ON m.demo_id = d.id
  WHERE m.user_id = v_uid
    AND d.expires_at > now()
  ORDER BY d.created_at DESC
  LIMIT 1;

  IF FOUND THEN
    RETURN v_demo;
  END IF;

  INSERT INTO public.demos (pair_code)
  VALUES (private.generate_pair_code())
  RETURNING * INTO v_demo;

  INSERT INTO private.demo_members (demo_id, user_id)
  VALUES (v_demo.id, v_uid);

  PERFORM private.seed_demo(v_demo.id);

  RETURN v_demo;
END;
$$;

CREATE OR REPLACE FUNCTION public.join_demo(p_pair_code text)
RETURNS public.demos
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_demo public.demos;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'validation: authentication required';
  END IF;

  SELECT * INTO v_demo
  FROM public.demos
  WHERE pair_code = upper(trim(p_pair_code))
    AND expires_at > now();

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found: demo session code not found or expired';
  END IF;

  INSERT INTO private.demo_members (demo_id, user_id)
  VALUES (v_demo.id, v_uid)
  ON CONFLICT DO NOTHING;

  RETURN v_demo;
END;
$$;

CREATE OR REPLACE FUNCTION public.reset_demo(p_demo_id uuid)
RETURNS public.demos
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_demo public.demos;
BEGIN
  IF NOT private.is_demo_member(p_demo_id) THEN
    RAISE EXCEPTION 'not_found: demo session not accessible';
  END IF;

  DELETE FROM public.bookings WHERE demo_id = p_demo_id;
  DELETE FROM public.watches WHERE demo_id = p_demo_id;
  DELETE FROM public.clients WHERE demo_id = p_demo_id;

  PERFORM private.seed_demo(p_demo_id);

  UPDATE public.demos
  SET next_number = 1041,
      revision = revision + 1,
      expires_at = now() + interval '24 hours'
  WHERE id = p_demo_id
  RETURNING * INTO v_demo;

  RETURN v_demo;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_booking(
  p_demo_id uuid,
  p_payload jsonb
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_watch_class text;
  v_caliber_factor integer;
  v_watchmaker_req text;
  v_watchmaker_id text;
  v_starts_at timestamptz;
  v_ends_at timestamptz;
  v_handoff text;
  v_client_name text;
  v_client_phone text;
  v_brand text;
  v_model text;
  v_reference text;
  v_notes text;
  v_items jsonb;
  v_item jsonb;
  v_svc public.services;
  v_zone_id text;
  v_zone_complexity integer;
  v_line_price integer;
  v_line_minutes integer;
  v_subtotal integer := 0;
  v_total_minutes integer := 0;
  v_client_id uuid;
  v_watch_id uuid;
  v_next_num integer;
  v_booking public.bookings;
  v_wm record;
BEGIN
  IF NOT private.is_demo_member(p_demo_id) THEN
    RAISE EXCEPTION 'not_found: demo session not accessible';
  END IF;

  -- Strictly reject any client-supplied price or total fields
  IF p_payload ? 'price' OR p_payload ? 'subtotal' OR p_payload ? 'total' THEN
    RAISE EXCEPTION 'validation: client-supplied prices are rejected';
  END IF;

  v_watch_class := p_payload->>'watch_class';
  SELECT caliber_factor INTO v_caliber_factor
  FROM public.watch_classes WHERE id = v_watch_class;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'validation: unknown watch_class';
  END IF;

  v_items := p_payload->'items';
  IF v_items IS NULL OR jsonb_typeof(v_items) <> 'array' OR jsonb_array_length(v_items) = 0 THEN
    RAISE EXCEPTION 'validation: at least one service item is required';
  END IF;

  -- Validate items & compute server-side subtotal and total minutes
  FOR v_item IN SELECT * FROM jsonb_array_elements(v_items) LOOP
    IF v_item ? 'price' OR v_item ? 'minutes' THEN
      RAISE EXCEPTION 'validation: client-supplied item prices are rejected';
    END IF;

    SELECT * INTO v_svc FROM public.services WHERE id = v_item->>'service_id';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'validation: unknown service_id';
    END IF;

    v_zone_id := NULLIF(v_item->>'zone_id', '');
    IF v_svc.scope = 'watch' THEN
      IF v_zone_id IS NOT NULL THEN
        RAISE EXCEPTION 'validation: whole-watch service cannot have zone_id';
      END IF;
      v_zone_complexity := 100;
    ELSE
      IF v_zone_id IS NULL OR NOT (v_zone_id = ANY(v_svc.zones)) THEN
        RAISE EXCEPTION 'validation: invalid zone_id for service';
      END IF;
      SELECT complexity INTO v_zone_complexity FROM public.zones WHERE id = v_zone_id;
    END IF;

    v_line_price := GREATEST(
      v_svc.min_price,
      private.calc_work(v_svc.base_price, v_caliber_factor, v_zone_complexity)
    );
    v_line_minutes := private.calc_work(v_svc.base_minutes, v_caliber_factor, v_zone_complexity);
    v_subtotal := v_subtotal + v_line_price;
    v_total_minutes := v_total_minutes + v_line_minutes;
  END LOOP;

  v_starts_at := (p_payload->>'starts_at')::timestamptz;
  IF v_starts_at IS NULL OR v_starts_at <= now() THEN
    RAISE EXCEPTION 'validation: starts_at must be in the future';
  END IF;
  v_ends_at := private.compute_ends_at(v_starts_at, v_total_minutes);

  v_handoff := COALESCE(p_payload->>'handoff_mode', 'studio');
  v_client_name := trim(COALESCE(p_payload->>'client_name', ''));
  v_client_phone := trim(COALESCE(p_payload->>'client_phone', ''));
  v_brand := trim(COALESCE(p_payload->>'watch_brand', ''));
  v_model := trim(COALESCE(p_payload->>'watch_model', ''));
  v_reference := trim(COALESCE(p_payload->>'watch_reference', ''));
  v_notes := trim(COALESCE(p_payload->>'notes', ''));

  IF length(v_client_name) = 0 OR length(regexp_replace(v_client_phone, '\D', '', 'g')) NOT BETWEEN 7 AND 15 THEN
    RAISE EXCEPTION 'validation: valid client name and phone (7-15 digits) are required';
  END IF;
  IF length(v_brand) = 0 OR length(v_model) = 0 THEN
    RAISE EXCEPTION 'validation: watch brand and model are required';
  END IF;

  -- Resolve watchmaker ('any' or explicit id)
  v_watchmaker_req := COALESCE(p_payload->>'watchmaker_id', 'any');
  IF v_watchmaker_req = 'any' THEN
    FOR v_wm IN SELECT id FROM public.watchmakers ORDER BY id LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.demo_id = p_demo_id
          AND b.watchmaker_id = v_wm.id
          AND b.status <> 'cancelled'
          AND tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(v_starts_at, v_ends_at, '[)')
      ) THEN
        v_watchmaker_id := v_wm.id;
        EXIT;
      END IF;
    END LOOP;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.watchmakers WHERE id = v_watchmaker_req) THEN
      RAISE EXCEPTION 'validation: unknown watchmaker_id';
    END IF;
    v_watchmaker_id := v_watchmaker_req;
  END IF;

  IF v_watchmaker_id IS NULL THEN
    RAISE EXCEPTION 'slot_taken: no watchmaker available for this slot';
  END IF;

  -- Reuse existing client by phone digits or insert new
  SELECT id INTO v_client_id
  FROM public.clients
  WHERE demo_id = p_demo_id
    AND regexp_replace(phone, '\D', '', 'g') = regexp_replace(v_client_phone, '\D', '', 'g')
  LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO public.clients (demo_id, name, phone)
    VALUES (p_demo_id, v_client_name, v_client_phone)
    RETURNING id INTO v_client_id;
  END IF;

  INSERT INTO public.watches (demo_id, client_id, brand, model, reference, watch_class)
  VALUES (p_demo_id, v_client_id, v_brand, v_model, v_reference, v_watch_class)
  RETURNING id INTO v_watch_id;

  UPDATE public.demos
  SET next_number = next_number + 1,
      revision = revision + 1
  WHERE id = p_demo_id
  RETURNING next_number - 1 INTO v_next_num;

  BEGIN
    INSERT INTO public.bookings (
      demo_id, number, client_id, watch_id, watchmaker_id, handoff_mode,
      starts_at, ends_at, status, discount_pct, subtotal, notes
    ) VALUES (
      p_demo_id, 'CS-' || v_next_num, v_client_id, v_watch_id, v_watchmaker_id, v_handoff,
      v_starts_at, v_ends_at, 'received', 0, v_subtotal, v_notes
    ) RETURNING * INTO v_booking;
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION 'slot_taken: time slot is already booked for this watchmaker';
  END;

  -- Insert line items (unique index prevents duplicate (service_id, zone_id))
  FOR v_item IN SELECT * FROM jsonb_array_elements(v_items) LOOP
    SELECT * INTO v_svc FROM public.services WHERE id = v_item->>'service_id';
    v_zone_id := NULLIF(v_item->>'zone_id', '');
    IF v_svc.scope = 'watch' THEN
      v_zone_complexity := 100;
    ELSE
      SELECT complexity INTO v_zone_complexity FROM public.zones WHERE id = v_zone_id;
    END IF;

    v_line_price := GREATEST(
      v_svc.min_price,
      private.calc_work(v_svc.base_price, v_caliber_factor, v_zone_complexity)
    );
    v_line_minutes := private.calc_work(v_svc.base_minutes, v_caliber_factor, v_zone_complexity);

    INSERT INTO public.booking_items (
      demo_id, booking_id, service_id, zone_id, service_name, price, minutes
    ) VALUES (
      p_demo_id, v_booking.id, v_svc.id, v_zone_id, v_svc.name, v_line_price, v_line_minutes
    );
  END LOOP;

  RETURN v_booking;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_status(
  p_booking_id uuid,
  p_status text
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_booking public.bookings;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR NOT private.is_demo_member(v_booking.demo_id) THEN
    RAISE EXCEPTION 'not_found: booking not found';
  END IF;

  IF NOT private.can_transition_status(v_booking.status, p_status) THEN
    RAISE EXCEPTION 'validation: invalid status transition';
  END IF;

  UPDATE public.bookings
  SET status = p_status,
      delivered_at = CASE WHEN p_status = 'delivered' THEN now() ELSE NULL END
  WHERE id = p_booking_id
  RETURNING * INTO v_booking;

  UPDATE public.demos SET revision = revision + 1 WHERE id = v_booking.demo_id;
  RETURN v_booking;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_order(
  p_booking_id uuid,
  p_discount_pct integer DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_items jsonb DEFAULT NULL
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_booking public.bookings;
  v_watch_class text;
  v_caliber_factor integer;
  v_item jsonb;
  v_svc public.services;
  v_zone_id text;
  v_zone_complexity integer;
  v_subtotal integer := 0;
  v_total_minutes integer := 0;
  v_line_price integer;
  v_line_minutes integer;
  v_next_ends_at timestamptz;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR NOT private.is_demo_member(v_booking.demo_id) THEN
    RAISE EXCEPTION 'not_found: booking not found';
  END IF;

  IF p_discount_pct IS NOT NULL AND (p_discount_pct < 0 OR p_discount_pct > 30) THEN
    RAISE EXCEPTION 'validation: discount_pct must be 0..30';
  END IF;

  IF p_items IS NOT NULL THEN
    IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
      RAISE EXCEPTION 'validation: order must contain at least one item';
    END IF;

    SELECT w.watch_class, wc.caliber_factor
      INTO v_watch_class, v_caliber_factor
    FROM public.watches w
    JOIN public.watch_classes wc ON wc.id = w.watch_class
    WHERE w.id = v_booking.watch_id;

    DELETE FROM public.booking_items WHERE booking_id = p_booking_id;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
      SELECT * INTO v_svc FROM public.services WHERE id = v_item->>'service_id';
      IF NOT FOUND THEN
        RAISE EXCEPTION 'validation: unknown service_id';
      END IF;
      v_zone_id := NULLIF(v_item->>'zone_id', '');
      IF v_svc.scope = 'watch' THEN
        v_zone_complexity := 100;
      ELSE
        SELECT complexity INTO v_zone_complexity FROM public.zones WHERE id = v_zone_id;
      END IF;
      v_line_price := GREATEST(
        v_svc.min_price,
        private.calc_work(v_svc.base_price, v_caliber_factor, v_zone_complexity)
      );
      v_line_minutes := private.calc_work(v_svc.base_minutes, v_caliber_factor, v_zone_complexity);
      v_subtotal := v_subtotal + v_line_price;
      v_total_minutes := v_total_minutes + v_line_minutes;

      INSERT INTO public.booking_items (
        demo_id, booking_id, service_id, zone_id, service_name, price, minutes
      ) VALUES (
        v_booking.demo_id, p_booking_id, v_svc.id, v_zone_id, v_svc.name, v_line_price, v_line_minutes
      );
    END LOOP;

    v_next_ends_at := private.compute_ends_at(v_booking.starts_at, v_total_minutes);

    BEGIN
      UPDATE public.bookings
      SET subtotal = v_subtotal,
          ends_at = v_next_ends_at,
          discount_pct = COALESCE(p_discount_pct, discount_pct),
          notes = COALESCE(trim(p_notes), notes)
      WHERE id = p_booking_id
      RETURNING * INTO v_booking;
    EXCEPTION WHEN exclusion_violation THEN
      RAISE EXCEPTION 'slot_taken: updated duration overlaps watchmaker schedule';
    END;
  ELSE
    UPDATE public.bookings
    SET discount_pct = COALESCE(p_discount_pct, discount_pct),
        notes = COALESCE(trim(p_notes), notes)
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;
  END IF;

  UPDATE public.demos SET revision = revision + 1 WHERE id = v_booking.demo_id;
  RETURN v_booking;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_intake_marks(
  p_booking_id uuid,
  p_marks jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_demo_id uuid;
  v_mark jsonb;
BEGIN
  SELECT demo_id INTO v_demo_id FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR NOT private.is_demo_member(v_demo_id) THEN
    RAISE EXCEPTION 'not_found: booking not found';
  END IF;

  DELETE FROM public.intake_marks WHERE booking_id = p_booking_id;

  FOR v_mark IN SELECT * FROM jsonb_array_elements(COALESCE(p_marks, '[]'::jsonb)) LOOP
    INSERT INTO public.intake_marks (demo_id, booking_id, x, y, kind, note)
    VALUES (
      v_demo_id,
      p_booking_id,
      (v_mark->>'x')::numeric(5,4),
      (v_mark->>'y')::numeric(5,4),
      v_mark->>'kind',
      COALESCE(trim(v_mark->>'note'), '')
    );
  END LOOP;

  UPDATE public.demos SET revision = revision + 1 WHERE id = v_demo_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_timing_readings(
  p_booking_id uuid,
  p_readings jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_demo_id uuid;
  v_r jsonb;
BEGIN
  SELECT demo_id INTO v_demo_id FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR NOT private.is_demo_member(v_demo_id) THEN
    RAISE EXCEPTION 'not_found: booking not found';
  END IF;

  FOR v_r IN SELECT * FROM jsonb_array_elements(COALESCE(p_readings, '[]'::jsonb)) LOOP
    INSERT INTO public.timing_readings (
      demo_id, booking_id, stage, rate_spd, amplitude_deg, beat_error_ms, water_atm, measured_at
    ) VALUES (
      v_demo_id,
      p_booking_id,
      v_r->>'stage',
      (v_r->>'rate_spd')::numeric(5,1),
      (v_r->>'amplitude_deg')::integer,
      (v_r->>'beat_error_ms')::numeric(3,1),
      (v_r->>'water_atm')::integer,
      now()
    )
    ON CONFLICT (booking_id, stage) DO UPDATE SET
      rate_spd = EXCLUDED.rate_spd,
      amplitude_deg = EXCLUDED.amplitude_deg,
      beat_error_ms = EXCLUDED.beat_error_ms,
      water_atm = EXCLUDED.water_atm,
      measured_at = now();
  END LOOP;

  UPDATE public.demos SET revision = revision + 1 WHERE id = v_demo_id;
END;
$$;

-- Restrict RPC execution strictly to authenticated role
REVOKE ALL ON FUNCTION public.start_demo() FROM public, anon;
REVOKE ALL ON FUNCTION public.join_demo(text) FROM public, anon;
REVOKE ALL ON FUNCTION public.reset_demo(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.create_booking(uuid, jsonb) FROM public, anon;
REVOKE ALL ON FUNCTION public.set_status(uuid, text) FROM public, anon;
REVOKE ALL ON FUNCTION public.update_order(uuid, integer, text, jsonb) FROM public, anon;
REVOKE ALL ON FUNCTION public.save_intake_marks(uuid, jsonb) FROM public, anon;
REVOKE ALL ON FUNCTION public.save_timing_readings(uuid, jsonb) FROM public, anon;

GRANT EXECUTE ON FUNCTION public.start_demo() TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_demo(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reset_demo(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_booking(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_order(uuid, integer, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_intake_marks(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_timing_readings(uuid, jsonb) TO authenticated;

-- Calibre Studio — Migration 1: Schema, Catalog, RLS & Exclusion Constraints
-- Safe to run in both Supabase Postgres and local PGlite tests.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Private schema for membership, seeds, and internal helpers (never exposed via PostgREST)
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM public, anon, authenticated;

-- =============================================================================
-- 1. READ-ONLY SHARED CATALOG TABLES (mirrors shared/catalog.json)
-- =============================================================================
CREATE TABLE public.watch_classes (
  id text PRIMARY KEY,
  name text NOT NULL,
  subtitle text NOT NULL,
  case_mm integer NOT NULL,
  caliber_factor integer NOT NULL
);

CREATE TABLE public.zones (
  id text PRIMARY KEY,
  name text NOT NULL,
  layer_order integer NOT NULL,
  complexity integer NOT NULL
);

CREATE TABLE public.services (
  id text PRIMARY KEY,
  name text NOT NULL,
  short_description text NOT NULL,
  scope text NOT NULL CHECK (scope IN ('zone', 'watch')),
  zones text[] NOT NULL DEFAULT '{}',
  base_price integer NOT NULL,
  base_minutes integer NOT NULL,
  min_price integer NOT NULL
);

CREATE TABLE public.watchmakers (
  id text PRIMARY KEY,
  name text NOT NULL,
  title text NOT NULL
);

INSERT INTO public.watch_classes (id, name, subtitle, case_mm, caliber_factor) VALUES
  ('dress', 'Dress Mechanical', 'Three-hand manual or automatic', 38, 100),
  ('diver', 'Diver / GMT', 'Screw-down crown, rotating bezel, 300m', 42, 120),
  ('chronograph', 'Chronograph', 'Column-wheel or cam mechanical chronograph', 41, 145);

INSERT INTO public.zones (id, name, layer_order, complexity) VALUES
  ('crystal', 'Sapphire Crystal', 1, 100),
  ('bezel', 'Bezel & Crown', 2, 110),
  ('dial', 'Dial & Hands', 3, 125),
  ('movement', 'Mechanical Movement', 4, 150),
  ('case_bracelet', 'Case & Bracelet', 5, 105);

INSERT INTO public.services (id, name, short_description, scope, zones, base_price, base_minutes, min_price) VALUES
  ('overhaul', 'Full Mechanical Overhaul', 'Complete disassembly, ultrasonic wash, Moebius lubrication & 5-position regulation.', 'zone', ARRAY['movement'], 280, 160, 350),
  ('regulation', 'Timing Regulation & Demagnetization', 'Demagnetization, beat-error correction & precision rate adjustment.', 'zone', ARRAY['movement'], 60, 35, 95),
  ('crystal_replace', 'Sapphire Crystal Replacement', 'Anti-reflective sapphire glass replacement with fresh crystal gasket.', 'zone', ARRAY['crystal'], 180, 60, 180),
  ('bezel_service', 'Bezel & Crown Service', 'Click-spring alignment, crown tube inspection & tactile torque calibration.', 'zone', ARRAY['bezel'], 120, 50, 120),
  ('dial_restore', 'Dial Cleaning & Lume Relume', 'Dust removal, hand realignment & Swiss Super-LumiNova reapplication.', 'zone', ARRAY['dial'], 140, 80, 150),
  ('case_polish', 'Case & Bracelet Refinishing', 'Factory satin brushing & mirror chamfer restoration preserving sharp edges.', 'zone', ARRAY['case_bracelet'], 160, 90, 150),
  ('pressure_test', 'Gaskets & 10 ATM Pressure Test', 'Full Viton gasket kit replacement with dry & wet pressure certification.', 'watch', '{}', 85, 40, 85),
  ('ultrasonic', 'Ultrasonic Case & Bracelet Wash', 'Deep ultrasonic bath for bracelet links, clasp & case exterior.', 'watch', '{}', 65, 30, 65);

INSERT INTO public.watchmakers (id, name, title) VALUES
  ('henrik', 'Henrik Lindholm', 'Master Watchmaker · Chronographs'),
  ('claire', 'Claire Beaumont', 'Senior Horologist · Vintage & Dress'),
  ('kenji', 'Kenji Takahashi', 'Movement Specialist · Regulation'),
  ('marco', 'Marco Bellini', 'Case & Refinishing Artisan');

-- =============================================================================
-- 2. DEMO SESSION & OPERATIONAL TABLES (isolated by demo_id)
-- =============================================================================
CREATE TABLE public.demos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pair_code text NOT NULL UNIQUE CHECK (pair_code ~ '^[A-HJ-KM-NP-TV-Z2-9]{8}$'),
  next_number integer NOT NULL DEFAULT 1041,
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours')
);

CREATE TABLE private.demo_members (
  demo_id uuid NOT NULL REFERENCES public.demos(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (demo_id, user_id)
);

CREATE INDEX idx_demo_members_user ON private.demo_members (user_id);

CREATE TABLE public.clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_id uuid NOT NULL REFERENCES public.demos(id) ON DELETE CASCADE,
  name text NOT NULL,
  phone text NOT NULL
);

CREATE INDEX idx_clients_demo ON public.clients (demo_id);

CREATE TABLE public.watches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_id uuid NOT NULL REFERENCES public.demos(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  brand text NOT NULL,
  model text NOT NULL,
  reference text NOT NULL DEFAULT '',
  watch_class text NOT NULL REFERENCES public.watch_classes(id)
);

CREATE INDEX idx_watches_demo ON public.watches (demo_id);

CREATE TABLE public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_id uuid NOT NULL REFERENCES public.demos(id) ON DELETE CASCADE,
  number text NOT NULL,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  watch_id uuid NOT NULL REFERENCES public.watches(id) ON DELETE RESTRICT,
  watchmaker_id text NOT NULL REFERENCES public.watchmakers(id),
  handoff_mode text NOT NULL CHECK (handoff_mode IN ('studio', 'courier')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'diagnostics', 'in_service', 'timing_test', 'ready', 'delivered', 'cancelled')),
  discount_pct integer NOT NULL DEFAULT 0 CHECK (discount_pct BETWEEN 0 AND 30),
  subtotal integer NOT NULL CHECK (subtotal >= 0),
  total integer GENERATED ALWAYS AS (floor(((subtotal * (100 - discount_pct) + 50)::numeric) / 100)::integer) STORED,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  CHECK (ends_at > starts_at),
  UNIQUE (demo_id, number),
  CONSTRAINT bookings_no_watchmaker_overlap
    EXCLUDE USING gist (
      demo_id WITH =,
      watchmaker_id WITH =,
      tstzrange(starts_at, ends_at, '[)') WITH &&
    ) WHERE (status <> 'cancelled')
);

CREATE INDEX idx_bookings_demo ON public.bookings (demo_id);

CREATE TABLE public.booking_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_id uuid NOT NULL REFERENCES public.demos(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  service_id text NOT NULL REFERENCES public.services(id),
  zone_id text REFERENCES public.zones(id),
  service_name text NOT NULL,
  price integer NOT NULL CHECK (price >= 0),
  minutes integer NOT NULL CHECK (minutes > 0)
);

CREATE UNIQUE INDEX idx_booking_items_unique_pair
  ON public.booking_items (booking_id, service_id, coalesce(zone_id, '__watch__'));
CREATE INDEX idx_booking_items_demo ON public.booking_items (demo_id);

CREATE TABLE public.intake_marks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_id uuid NOT NULL REFERENCES public.demos(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  x numeric(5,4) NOT NULL CHECK (x >= 0 AND x <= 1),
  y numeric(5,4) NOT NULL CHECK (y >= 0 AND y <= 1),
  kind text NOT NULL CHECK (kind IN ('scratch', 'dent', 'lume_wear', 'moisture')),
  note text NOT NULL DEFAULT ''
);

CREATE INDEX idx_intake_marks_demo ON public.intake_marks (demo_id);

CREATE TABLE public.timing_readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_id uuid NOT NULL REFERENCES public.demos(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  stage text NOT NULL CHECK (stage IN ('before', 'after')),
  rate_spd numeric(5,1) NOT NULL,
  amplitude_deg integer NOT NULL CHECK (amplitude_deg BETWEEN 0 AND 400),
  beat_error_ms numeric(3,1) NOT NULL CHECK (beat_error_ms >= 0),
  water_atm integer NOT NULL CHECK (water_atm >= 0),
  measured_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id, stage)
);

CREATE INDEX idx_timing_readings_demo ON public.timing_readings (demo_id);

-- =============================================================================
-- 3. MEMBERSHIP HELPER & ROW-LEVEL SECURITY (RLS)
-- =============================================================================
CREATE OR REPLACE FUNCTION private.is_demo_member(p_demo_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM private.demo_members dm
    WHERE dm.demo_id = p_demo_id
      AND dm.user_id = (SELECT auth.uid())
  );
$$;

REVOKE ALL ON FUNCTION private.is_demo_member(uuid) FROM public, anon;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_demo_member(uuid) TO authenticated;

-- Enable RLS on EVERY exposed table
ALTER TABLE public.watch_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.watchmakers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.watches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.intake_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timing_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.demo_members ENABLE ROW LEVEL SECURITY;

-- Catalog read-only policies
CREATE POLICY catalog_read_watch_classes ON public.watch_classes FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY catalog_read_zones ON public.zones FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY catalog_read_services ON public.services FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY catalog_read_watchmakers ON public.watchmakers FOR SELECT TO anon, authenticated USING (true);

-- Demo-scoped SELECT-only policies (all writes happen exclusively through SECURITY DEFINER RPCs)
CREATE POLICY demo_select_demos ON public.demos FOR SELECT TO authenticated USING (private.is_demo_member(id));
CREATE POLICY demo_select_clients ON public.clients FOR SELECT TO authenticated USING (private.is_demo_member(demo_id));
CREATE POLICY demo_select_watches ON public.watches FOR SELECT TO authenticated USING (private.is_demo_member(demo_id));
CREATE POLICY demo_select_bookings ON public.bookings FOR SELECT TO authenticated USING (private.is_demo_member(demo_id));
CREATE POLICY demo_select_booking_items ON public.booking_items FOR SELECT TO authenticated USING (private.is_demo_member(demo_id));
CREATE POLICY demo_select_intake_marks ON public.intake_marks FOR SELECT TO authenticated USING (private.is_demo_member(demo_id));
CREATE POLICY demo_select_timing_readings ON public.timing_readings FOR SELECT TO authenticated USING (private.is_demo_member(demo_id));

-- Explicit least-privilege table grants (SELECT only — zero direct INSERT/UPDATE/DELETE)
REVOKE ALL ON public.watch_classes, public.zones, public.services, public.watchmakers FROM public, anon, authenticated;
REVOKE ALL ON public.demos, public.clients, public.watches, public.bookings, public.booking_items, public.intake_marks, public.timing_readings FROM public, anon, authenticated;

GRANT SELECT ON public.watch_classes, public.zones, public.services, public.watchmakers TO anon, authenticated;
GRANT SELECT ON public.demos, public.clients, public.watches, public.bookings, public.booking_items, public.intake_marks, public.timing_readings TO authenticated;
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
-- Calibre Studio — Migration 3: Realtime (demos only) & pg_cron session cleanup

-- Subscribe Realtime ONLY to public.demos (revision bumps trigger client snapshot reloads)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'demos'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.demos;
    END IF;
  END IF;
END;
$$;

-- Hourly cleanup of expired demo sessions via pg_cron (when enabled in Supabase)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'calibre-cleanup-expired-demos',
      '15 * * * *',
      $cron$DELETE FROM public.demos WHERE expires_at < now();$cron$
    );
  END IF;
END;
$$;
-- Calibre Studio — Migration 4: Additional work requests (workshop proposes, owner decides)

CREATE TABLE public.work_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_id uuid NOT NULL REFERENCES public.demos(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  service_id text NOT NULL REFERENCES public.services(id),
  zone_id text REFERENCES public.zones(id),
  service_name text NOT NULL,
  price integer NOT NULL CHECK (price >= 0),
  minutes integer NOT NULL CHECK (minutes > 0),
  note text NOT NULL CHECK (length(note) BETWEEN 1 AND 280),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'declined', 'withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  CHECK ((status = 'pending') = (decided_at IS NULL))
);

CREATE INDEX idx_work_requests_demo ON public.work_requests (demo_id);
CREATE INDEX idx_work_requests_booking ON public.work_requests (booking_id);
CREATE UNIQUE INDEX idx_work_requests_one_pending
  ON public.work_requests (booking_id, service_id, coalesce(zone_id, '__watch__'))
  WHERE status = 'pending';

ALTER TABLE public.work_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY demo_select_work_requests ON public.work_requests
  FOR SELECT TO authenticated USING (private.is_demo_member(demo_id));
REVOKE ALL ON public.work_requests FROM public, anon, authenticated;
GRANT SELECT ON public.work_requests TO authenticated;

-- Extra minutes continue from the planned completion, or from now if that has already passed
CREATE OR REPLACE FUNCTION private.extend_ends_at(p_ends_at timestamptz, p_minutes integer)
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT private.compute_ends_at(GREATEST(p_ends_at, now()), p_minutes);
$$;

-- Keep the original seed and add one request that is waiting for an answer
ALTER FUNCTION private.seed_demo(uuid) RENAME TO seed_demo_orders;

CREATE FUNCTION private.seed_demo(p_demo_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.seed_demo_orders(p_demo_id);

  INSERT INTO public.work_requests (
    demo_id, booking_id, service_id, zone_id, service_name, price, minutes, note
  )
  SELECT p_demo_id, b.id, 'crystal_replace', 'crystal', 'Sapphire Crystal Replacement',
    260, 85,
    'With the bezel off, the hairline at 11 o’clock turns out to reach the gasket seat. The watch will not hold 10 ATM until the crystal is replaced.'
  FROM public.bookings b
  WHERE b.demo_id = p_demo_id AND b.number = 'CS-1035';
END;
$$;

CREATE FUNCTION public.propose_work(
  p_booking_id uuid,
  p_service_id text,
  p_zone_id text,
  p_note text
)
RETURNS public.work_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_booking public.bookings;
  v_svc public.services;
  v_caliber_factor integer;
  v_zone_complexity integer := 100;
  v_zone_id text := NULLIF(p_zone_id, '');
  v_note text := trim(COALESCE(p_note, ''));
  v_minutes integer;
  v_pending_minutes integer;
  v_request public.work_requests;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT private.is_demo_member(v_booking.demo_id) THEN
    RAISE EXCEPTION 'not_found: booking not found';
  END IF;
  IF v_booking.status NOT IN ('diagnostics', 'in_service', 'timing_test') THEN
    RAISE EXCEPTION 'validation: additional work can only be proposed while the watch is on the bench';
  END IF;
  IF length(v_note) NOT BETWEEN 1 AND 280 THEN
    RAISE EXCEPTION 'validation: describe the finding in 1 to 280 characters';
  END IF;

  SELECT * INTO v_svc FROM public.services WHERE id = p_service_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'validation: unknown service_id';
  END IF;
  IF v_svc.scope = 'watch' THEN
    IF v_zone_id IS NOT NULL THEN
      RAISE EXCEPTION 'validation: whole-watch service cannot have zone_id';
    END IF;
  ELSE
    IF v_zone_id IS NULL OR NOT (v_zone_id = ANY(v_svc.zones)) THEN
      RAISE EXCEPTION 'validation: invalid zone_id for service';
    END IF;
    SELECT complexity INTO v_zone_complexity FROM public.zones WHERE id = v_zone_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.booking_items i
    WHERE i.booking_id = p_booking_id
      AND i.service_id = v_svc.id AND i.zone_id IS NOT DISTINCT FROM v_zone_id
  ) OR EXISTS (
    SELECT 1 FROM public.work_requests r
    WHERE r.booking_id = p_booking_id AND r.status = 'pending'
      AND r.service_id = v_svc.id AND r.zone_id IS NOT DISTINCT FROM v_zone_id
  ) THEN
    RAISE EXCEPTION 'validation: this work is already in the order or waiting for an answer';
  END IF;

  SELECT wc.caliber_factor INTO v_caliber_factor
  FROM public.watches w
  JOIN public.watch_classes wc ON wc.id = w.watch_class
  WHERE w.id = v_booking.watch_id;

  v_minutes := private.calc_work(v_svc.base_minutes, v_caliber_factor, v_zone_complexity);

  -- The owner may approve everything, so all open requests must fit together
  SELECT COALESCE(sum(r.minutes), 0)::integer INTO v_pending_minutes
  FROM public.work_requests r
  WHERE r.booking_id = p_booking_id AND r.status = 'pending';

  IF EXISTS (
    SELECT 1 FROM public.bookings b
    WHERE b.demo_id = v_booking.demo_id
      AND b.watchmaker_id = v_booking.watchmaker_id
      AND b.id <> v_booking.id
      AND b.status <> 'cancelled'
      AND tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(
        v_booking.starts_at,
        private.extend_ends_at(v_booking.ends_at, v_pending_minutes + v_minutes),
        '[)'
      )
  ) THEN
    RAISE EXCEPTION 'slot_taken: this work would run into the next appointment';
  END IF;

  INSERT INTO public.work_requests (
    demo_id, booking_id, service_id, zone_id, service_name, price, minutes, note
  ) VALUES (
    v_booking.demo_id, p_booking_id, v_svc.id, v_zone_id, v_svc.name,
    GREATEST(v_svc.min_price, private.calc_work(v_svc.base_price, v_caliber_factor, v_zone_complexity)),
    v_minutes, v_note
  ) RETURNING * INTO v_request;

  UPDATE public.demos SET revision = revision + 1 WHERE id = v_booking.demo_id;
  RETURN v_request;
END;
$$;

CREATE FUNCTION public.decide_work(p_request_id uuid, p_decision text)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_request public.work_requests;
  v_booking public.bookings;
BEGIN
  IF p_decision IS NULL OR p_decision NOT IN ('approved', 'declined') THEN
    RAISE EXCEPTION 'validation: decision must be approved or declined';
  END IF;

  SELECT * INTO v_request FROM public.work_requests WHERE id = p_request_id;
  IF NOT FOUND OR NOT private.is_demo_member(v_request.demo_id) THEN
    RAISE EXCEPTION 'not_found: work request not found';
  END IF;

  -- Same lock order as propose_work and set_status: the booking first, then its requests
  SELECT * INTO v_booking FROM public.bookings WHERE id = v_request.booking_id FOR UPDATE;
  SELECT * INTO v_request FROM public.work_requests WHERE id = p_request_id FOR UPDATE;
  IF v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'validation: this request has already been answered or withdrawn';
  END IF;

  IF p_decision = 'approved' THEN
    BEGIN
      INSERT INTO public.booking_items (
        demo_id, booking_id, service_id, zone_id, service_name, price, minutes
      ) VALUES (
        v_request.demo_id, v_request.booking_id, v_request.service_id, v_request.zone_id,
        v_request.service_name, v_request.price, v_request.minutes
      );
      UPDATE public.bookings
      SET subtotal = subtotal + v_request.price,
          ends_at = private.extend_ends_at(ends_at, v_request.minutes)
      WHERE id = v_request.booking_id
      RETURNING * INTO v_booking;
    EXCEPTION
      WHEN unique_violation THEN
        RAISE EXCEPTION 'validation: this work is already in the order';
      WHEN exclusion_violation THEN
        RAISE EXCEPTION 'slot_taken: this work would run into the next appointment';
    END;
  END IF;

  UPDATE public.work_requests
  SET status = p_decision, decided_at = now()
  WHERE id = p_request_id;

  UPDATE public.demos SET revision = revision + 1 WHERE id = v_request.demo_id;
  RETURN v_booking;
END;
$$;

CREATE FUNCTION public.withdraw_work(p_request_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_demo_id uuid;
BEGIN
  SELECT demo_id INTO v_demo_id FROM public.work_requests WHERE id = p_request_id;
  IF NOT FOUND OR NOT private.is_demo_member(v_demo_id) THEN
    RAISE EXCEPTION 'not_found: work request not found';
  END IF;

  UPDATE public.work_requests
  SET status = 'withdrawn', decided_at = now()
  WHERE id = p_request_id AND status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'validation: this request has already been answered or withdrawn';
  END IF;

  UPDATE public.demos SET revision = revision + 1 WHERE id = v_demo_id;
END;
$$;

-- An order cannot be finished while a request is open; cancelling closes open requests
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
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT private.is_demo_member(v_booking.demo_id) THEN
    RAISE EXCEPTION 'not_found: booking not found';
  END IF;

  IF NOT private.can_transition_status(v_booking.status, p_status) THEN
    RAISE EXCEPTION 'validation: invalid status transition';
  END IF;

  IF p_status IN ('ready', 'delivered') AND EXISTS (
    SELECT 1 FROM public.work_requests
    WHERE booking_id = p_booking_id AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'validation: the client has not answered the additional work request yet';
  END IF;

  IF p_status = 'cancelled' THEN
    UPDATE public.work_requests
    SET status = 'withdrawn', decided_at = now()
    WHERE booking_id = p_booking_id AND status = 'pending';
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

REVOKE ALL ON FUNCTION private.extend_ends_at(timestamptz, integer) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.seed_demo(uuid) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.seed_demo_orders(uuid) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.propose_work(uuid, text, text, text) FROM public, anon;
REVOKE ALL ON FUNCTION public.decide_work(uuid, text) FROM public, anon;
REVOKE ALL ON FUNCTION public.withdraw_work(uuid) FROM public, anon;

GRANT EXECUTE ON FUNCTION public.propose_work(uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_work(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.withdraw_work(uuid) TO authenticated;
-- Calibre Studio — Migration 5: The client moves or cancels a booking before the watch is handed in

ALTER TABLE public.bookings
  ADD COLUMN rescheduled_from timestamptz,
  ADD COLUMN cancelled_by_client boolean NOT NULL DEFAULT false;

-- Locks the booking and returns it only while the client may still change it
CREATE FUNCTION private.lock_changeable_booking(p_booking_id uuid)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_booking public.bookings;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT private.is_demo_member(v_booking.demo_id) THEN
    RAISE EXCEPTION 'not_found: booking not found';
  END IF;
  IF v_booking.status <> 'received' OR v_booking.starts_at <= now() THEN
    RAISE EXCEPTION 'validation: this booking can no longer be changed online';
  END IF;
  RETURN v_booking;
END;
$$;

CREATE FUNCTION public.reschedule_booking(p_booking_id uuid, p_starts_at timestamptz)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_booking public.bookings;
  v_utc timestamp := p_starts_at AT TIME ZONE 'UTC';
  v_minutes integer;
BEGIN
  v_booking := private.lock_changeable_booking(p_booking_id);

  IF p_starts_at IS NULL OR p_starts_at <= now()
    OR v_utc <> date_trunc('hour', v_utc)
    OR extract(hour FROM v_utc) NOT BETWEEN 10 AND 17 THEN
    RAISE EXCEPTION 'validation: choose a future studio slot';
  END IF;
  IF p_starts_at = v_booking.starts_at THEN
    RAISE EXCEPTION 'validation: the booking already starts at this time';
  END IF;

  SELECT sum(minutes)::integer INTO v_minutes
  FROM public.booking_items WHERE booking_id = p_booking_id;

  BEGIN
    UPDATE public.bookings
    SET rescheduled_from = starts_at,
        starts_at = p_starts_at,
        ends_at = private.compute_ends_at(p_starts_at, v_minutes)
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION 'slot_taken: time slot is already booked for this watchmaker';
  END;

  UPDATE public.demos SET revision = revision + 1 WHERE id = v_booking.demo_id;
  RETURN v_booking;
END;
$$;

CREATE FUNCTION public.cancel_booking(p_booking_id uuid)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_booking public.bookings;
BEGIN
  v_booking := private.lock_changeable_booking(p_booking_id);
  UPDATE public.bookings SET cancelled_by_client = true WHERE id = p_booking_id;
  SELECT * INTO v_booking FROM public.set_status(p_booking_id, 'cancelled');
  RETURN v_booking;
END;
$$;

REVOKE ALL ON FUNCTION private.lock_changeable_booking(uuid) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.reschedule_booking(uuid, timestamptz) FROM public, anon;
REVOKE ALL ON FUNCTION public.cancel_booking(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.reschedule_booking(uuid, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_booking(uuid) TO authenticated;
-- Calibre Studio — Migration 6: Serial numbers and service history

ALTER TABLE public.watches
  ADD COLUMN serial text NOT NULL DEFAULT ''
  CHECK (
    serial = ''
    OR (
      length(serial) <= 40
      AND length(regexp_replace(serial, '[^A-Za-z0-9]', '', 'g')) BETWEEN 3 AND 24
    )
  );

CREATE FUNCTION private.assert_serial(p_serial text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_serial text := trim(COALESCE(p_serial, ''));
BEGIN
  IF v_serial <> '' AND (
    length(v_serial) > 40
    OR length(regexp_replace(v_serial, '[^A-Za-z0-9]', '', 'g')) NOT BETWEEN 3 AND 24
  ) THEN
    RAISE EXCEPTION 'validation: a serial number has 3 to 24 letters or digits';
  END IF;
  RETURN v_serial;
END;
$$;

-- create_booking keeps its body; the public entry point adds the serial number
ALTER FUNCTION public.create_booking(uuid, jsonb) SET SCHEMA private;
ALTER FUNCTION private.create_booking(uuid, jsonb) RENAME TO create_booking_base;

CREATE FUNCTION public.create_booking(p_demo_id uuid, p_payload jsonb)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_serial text := private.assert_serial(p_payload->>'watch_serial');
  v_booking public.bookings;
BEGIN
  v_booking := private.create_booking_base(p_demo_id, p_payload);
  IF v_serial <> '' THEN
    UPDATE public.watches SET serial = v_serial WHERE id = v_booking.watch_id;
  END IF;
  RETURN v_booking;
END;
$$;

CREATE FUNCTION public.set_watch_serial(p_booking_id uuid, p_serial text)
RETURNS void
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
  UPDATE public.watches SET serial = private.assert_serial(p_serial)
  WHERE id = v_booking.watch_id;
  UPDATE public.demos SET revision = revision + 1 WHERE id = v_booking.demo_id;
END;
$$;

-- Two earlier visits give the seeded Omega a history
ALTER FUNCTION private.seed_demo(uuid) RENAME TO seed_demo_requests;

CREATE FUNCTION private.seed_demo(p_demo_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  today_utc timestamptz := (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC');
  v_client uuid;
  v_watch uuid;
  v_first timestamptz := today_utc - interval '1840 days' + interval '10 hours';
  v_second timestamptz := today_utc - interval '760 days' + interval '10 hours';
  b1 uuid;
  b2 uuid;
BEGIN
  PERFORM private.seed_demo_requests(p_demo_id);

  UPDATE public.watches w SET serial = s.serial
  FROM (VALUES
    ('Omega', 'DX-7741 2905'),
    ('Jaeger-LeCoultre', 'DX-3108 6642'),
    ('Tudor', 'DX-5526 0917'),
    ('Blancpain', 'DX-2093 4418')
  ) AS s(brand, serial)
  WHERE w.demo_id = p_demo_id AND w.brand = s.brand;

  SELECT client_id, watch_id INTO v_client, v_watch
  FROM public.bookings WHERE demo_id = p_demo_id AND number = 'CS-1035';

  INSERT INTO public.bookings (
    demo_id, number, client_id, watch_id, watchmaker_id, handoff_mode,
    starts_at, ends_at, status, subtotal, notes, created_at, delivered_at
  ) VALUES (
    p_demo_id, 'CS-0412', v_client, v_watch, 'henrik', 'studio',
    v_first, private.compute_ends_at(v_first, 455), 'delivered', 830,
    'First full service. Mainspring and gaskets replaced.',
    v_first - interval '1 day', v_first + interval '4 days 6 hours'
  ) RETURNING id INTO b1;
  INSERT INTO public.bookings (
    demo_id, number, client_id, watch_id, watchmaker_id, handoff_mode,
    starts_at, ends_at, status, subtotal, notes, created_at, delivered_at
  ) VALUES (
    p_demo_id, 'CS-0768', v_client, v_watch, 'henrik', 'studio',
    v_second, private.compute_ends_at(v_second, 135), 'delivered', 255,
    'Magnetised by a phone case. Regulated in five positions.',
    v_second - interval '1 day', v_second + interval '1 day 6 hours'
  ) RETURNING id INTO b2;

  INSERT INTO public.booking_items (demo_id, booking_id, service_id, zone_id, service_name, price, minutes) VALUES
    (p_demo_id, b1, 'overhaul', 'movement', 'Full Mechanical Overhaul', 610, 350),
    (p_demo_id, b1, 'pressure_test', NULL, 'Gaskets & 10 ATM Pressure Test', 125, 60),
    (p_demo_id, b1, 'ultrasonic', NULL, 'Ultrasonic Case & Bracelet Wash', 95, 45),
    (p_demo_id, b2, 'regulation', 'movement', 'Timing Regulation & Demagnetization', 130, 75),
    (p_demo_id, b2, 'pressure_test', NULL, 'Gaskets & 10 ATM Pressure Test', 125, 60);

  INSERT INTO public.timing_readings (
    demo_id, booking_id, stage, rate_spd, amplitude_deg, beat_error_ms, water_atm, measured_at
  ) VALUES
    (p_demo_id, b1, 'before', -24.6, 218, 2.1, 3, v_first + interval '30 minutes'),
    (p_demo_id, b1, 'after', 1.4, 302, 0.1, 10, v_first + interval '2 hours'),
    (p_demo_id, b2, 'before', -9.8, 264, 0.9, 8, v_second + interval '30 minutes'),
    (p_demo_id, b2, 'after', 0.8, 291, 0.2, 10, v_second + interval '2 hours');
END;
$$;

REVOKE ALL ON FUNCTION private.assert_serial(text) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.create_booking_base(uuid, jsonb) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.seed_demo(uuid) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.seed_demo_requests(uuid) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_booking(uuid, jsonb) FROM public, anon;
REVOKE ALL ON FUNCTION public.set_watch_serial(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_booking(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_watch_serial(uuid, text) TO authenticated;

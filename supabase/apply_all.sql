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
  ('overhaul', 'Full Mechanical Overhaul', 'Complete disassembly, ultrasonic wash, fresh lubrication & 5-position regulation.', 'zone', ARRAY['movement'], 280, 160, 350),
  ('regulation', 'Timing Regulation & Demagnetization', 'Demagnetization, beat-error correction & precision rate adjustment.', 'zone', ARRAY['movement'], 60, 35, 95),
  ('crystal_replace', 'Sapphire Crystal Replacement', 'Anti-reflective sapphire glass replacement with fresh crystal gasket.', 'zone', ARRAY['crystal'], 180, 60, 180),
  ('bezel_service', 'Bezel & Crown Service', 'Click-spring alignment, crown tube inspection & tactile torque calibration.', 'zone', ARRAY['bezel'], 120, 50, 120),
  ('dial_restore', 'Dial Cleaning & Lume Relume', 'Dust removal, hand alignment & fresh luminous paint.', 'zone', ARRAY['dial'], 140, 80, 150),
  ('case_polish', 'Case & Bracelet Refinishing', 'Factory satin brushing & mirror chamfer restoration preserving sharp edges.', 'zone', ARRAY['case_bracelet'], 160, 90, 150),
  ('pressure_test', 'Gaskets & 10 ATM Pressure Test', 'Full rubber gasket kit replacement with dry & wet pressure certification.', 'watch', '{}', 85, 40, 85),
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
    VALUES (p_demo_id, c1, 'Aldermoor', 'Orbit Chronograph', 'AO.4210.01', 'chronograph') RETURNING id INTO w1;
  INSERT INTO public.watches (demo_id, client_id, brand, model, reference, watch_class)
    VALUES (p_demo_id, c2, 'Vaurelle', 'Slimline Thirty-Eight', 'VS-3801', 'dress') RETURNING id INTO w2;
  INSERT INTO public.watches (demo_id, client_id, brand, model, reference, watch_class)
    VALUES (p_demo_id, c3, 'Corwick', 'Harbour 39', 'CH-3901N', 'diver') RETURNING id INTO w3;
  INSERT INTO public.watches (demo_id, client_id, brand, model, reference, watch_class)
    VALUES (p_demo_id, c4, 'Brisane', 'Abyssal Automatic', 'BA-5015', 'diver') RETURNING id INTO w4;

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

-- Two earlier visits give the seeded Aldermoor a history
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
    ('Aldermoor', 'DX-7741 2905'),
    ('Vaurelle', 'DX-3108 6642'),
    ('Corwick', 'DX-5526 0917'),
    ('Brisane', 'DX-2093 4418')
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
-- Calibre Studio — Migration 7: Order history (append-only) and stricter order writes

-- =============================================================================
-- 1. APPEND-ONLY ORDER HISTORY
-- =============================================================================
CREATE TABLE public.order_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  demo_id uuid NOT NULL REFERENCES public.demos(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN (
    'order.created', 'order.status_changed', 'order.rescheduled', 'order.updated',
    'work.proposed', 'work.approved', 'work.declined', 'work.withdrawn',
    'intake.recorded', 'timing.recorded'
  )),
  actor text NOT NULL CHECK (actor IN ('client', 'workshop', 'api')),
  data jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_order_events_demo ON public.order_events (demo_id, id);
CREATE INDEX idx_order_events_booking ON public.order_events (booking_id, id);

ALTER TABLE public.order_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY demo_select_order_events ON public.order_events
  FOR SELECT TO authenticated USING (private.is_demo_member(demo_id));
REVOKE ALL ON public.order_events FROM public, anon, authenticated;
GRANT SELECT ON public.order_events TO authenticated;

-- Even the table owner cannot rewrite history. Rows leave only with their order (foreign key cascade).
CREATE FUNCTION private.protect_order_events()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'order history is append-only';
END;
$$;

CREATE TRIGGER order_events_append_only
  BEFORE UPDATE OR DELETE ON public.order_events
  FOR EACH ROW EXECUTE FUNCTION private.protect_order_events();

-- The API marks its transactions with calibre.actor. Seeding writes its own history.
CREATE FUNCTION private.log_order_event(
  p_demo_id uuid, p_booking_id uuid, p_kind text, p_actor text, p_data jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF current_setting('calibre.seeding', true) = 'on' THEN
    RETURN;
  END IF;
  INSERT INTO public.order_events (demo_id, booking_id, kind, actor, data)
  VALUES (
    p_demo_id, p_booking_id, p_kind,
    COALESCE(NULLIF(current_setting('calibre.actor', true), ''), p_actor),
    p_data
  );
END;
$$;

-- Triggers, not RPC code: a new write path cannot forget to record itself
CREATE FUNCTION private.on_booking_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM private.log_order_event(NEW.demo_id, NEW.id, 'order.created', 'client',
      jsonb_build_object('total', NEW.total, 'starts_at', NEW.starts_at));
    RETURN NULL;
  END IF;

  IF NEW.starts_at <> OLD.starts_at THEN
    PERFORM private.log_order_event(NEW.demo_id, NEW.id, 'order.rescheduled', 'client',
      jsonb_build_object('from', OLD.starts_at, 'to', NEW.starts_at));
  END IF;
  IF NEW.total <> OLD.total OR NEW.discount_pct <> OLD.discount_pct THEN
    PERFORM private.log_order_event(NEW.demo_id, NEW.id, 'order.updated', 'workshop',
      jsonb_build_object(
        'from_total', OLD.total, 'to_total', NEW.total, 'discount_pct', NEW.discount_pct));
  END IF;
  IF NEW.status <> OLD.status THEN
    PERFORM private.log_order_event(NEW.demo_id, NEW.id, 'order.status_changed',
      CASE WHEN NEW.cancelled_by_client THEN 'client' ELSE 'workshop' END,
      jsonb_build_object('from', OLD.status, 'to', NEW.status));
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER bookings_history
  AFTER INSERT OR UPDATE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION private.on_booking_change();

CREATE FUNCTION private.on_work_request_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status = OLD.status THEN
    RETURN NULL;
  END IF;
  PERFORM private.log_order_event(NEW.demo_id, NEW.booking_id,
    CASE NEW.status WHEN 'pending' THEN 'work.proposed' ELSE 'work.' || NEW.status END,
    CASE WHEN NEW.status IN ('approved', 'declined') THEN 'client' ELSE 'workshop' END,
    jsonb_build_object('service_name', NEW.service_name, 'price', NEW.price));
  RETURN NULL;
END;
$$;

CREATE TRIGGER work_requests_history
  AFTER INSERT OR UPDATE ON public.work_requests
  FOR EACH ROW EXECUTE FUNCTION private.on_work_request_change();

-- Saving the order card sends the readings again: only new values are history
CREATE FUNCTION private.on_timing_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.rate_spd, NEW.amplitude_deg, NEW.beat_error_ms, NEW.water_atm)
    = (OLD.rate_spd, OLD.amplitude_deg, OLD.beat_error_ms, OLD.water_atm) THEN
    RETURN NULL;
  END IF;
  PERFORM private.log_order_event(NEW.demo_id, NEW.booking_id, 'timing.recorded', 'workshop',
    jsonb_build_object('stage', NEW.stage, 'rate_spd', NEW.rate_spd));
  RETURN NULL;
END;
$$;

CREATE TRIGGER timing_readings_history
  AFTER INSERT OR UPDATE ON public.timing_readings
  FOR EACH ROW EXECUTE FUNCTION private.on_timing_change();

-- History for orders that existed before it was recorded: only facts that carry their own date
CREATE FUNCTION private.backfill_order_events(p_demo_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.order_events (demo_id, booking_id, kind, actor, data, created_at)
  SELECT p_demo_id, f.booking_id, f.kind, f.actor, f.data, LEAST(f.at, now())
  FROM (
    SELECT b.id AS booking_id, 'order.created' AS kind, 'client' AS actor,
      jsonb_build_object('total', b.total, 'starts_at', b.starts_at) AS data, b.created_at AS at, 1 AS step
    FROM public.bookings b WHERE b.demo_id = p_demo_id
    UNION ALL
    SELECT t.booking_id, 'timing.recorded', 'workshop',
      jsonb_build_object('stage', t.stage, 'rate_spd', t.rate_spd), t.measured_at, 2
    FROM public.timing_readings t WHERE t.demo_id = p_demo_id
    UNION ALL
    SELECT r.booking_id, 'work.proposed', 'workshop',
      jsonb_build_object('service_name', r.service_name, 'price', r.price), r.created_at, 3
    FROM public.work_requests r WHERE r.demo_id = p_demo_id
    UNION ALL
    SELECT r.booking_id, 'work.' || r.status,
      CASE WHEN r.status = 'withdrawn' THEN 'workshop' ELSE 'client' END,
      jsonb_build_object('service_name', r.service_name, 'price', r.price), r.decided_at, 4
    FROM public.work_requests r WHERE r.demo_id = p_demo_id AND r.decided_at IS NOT NULL
    UNION ALL
    SELECT b.id, 'order.status_changed', 'workshop',
      jsonb_build_object('from', 'ready', 'to', 'delivered'), b.delivered_at, 5
    FROM public.bookings b WHERE b.demo_id = p_demo_id AND b.delivered_at IS NOT NULL
  ) f
  ORDER BY LEAST(f.at, now()), f.step;
$$;

ALTER FUNCTION private.seed_demo(uuid) RENAME TO seed_demo_visits;

CREATE FUNCTION private.seed_demo(p_demo_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM set_config('calibre.seeding', 'on', true);
  PERFORM private.seed_demo_visits(p_demo_id);
  PERFORM set_config('calibre.seeding', 'backfill', true);
  PERFORM private.backfill_order_events(p_demo_id);
  PERFORM set_config('calibre.seeding', 'off', true);
END;
$$;

SELECT private.backfill_order_events(id) FROM public.demos;

-- =============================================================================
-- 2. ONE PLACE THAT VALIDATES AND PRICES A LIST OF SERVICES
-- =============================================================================
CREATE FUNCTION private.price_items(p_watch_class text, p_items jsonb)
RETURNS TABLE (service_id text, zone_id text, service_name text, price integer, minutes integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_factor integer;
  v_item jsonb;
  v_svc public.services;
  v_zone text;
  v_complexity integer;
  v_seen text[] := '{}';
BEGIN
  SELECT wc.caliber_factor INTO v_factor FROM public.watch_classes wc WHERE wc.id = p_watch_class;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'validation: unknown watch_class';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'validation: at least one service item is required';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'validation: every item is an object with service_id and zone_id';
    END IF;
    IF v_item ? 'price' OR v_item ? 'minutes' THEN
      RAISE EXCEPTION 'validation: client-supplied item prices are rejected';
    END IF;
    SELECT * INTO v_svc FROM public.services s WHERE s.id = v_item->>'service_id';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'validation: unknown service_id';
    END IF;

    v_zone := NULLIF(v_item->>'zone_id', '');
    IF v_svc.scope = 'watch' THEN
      IF v_zone IS NOT NULL THEN
        RAISE EXCEPTION 'validation: whole-watch service cannot have zone_id';
      END IF;
      v_complexity := 100;
    ELSE
      IF v_zone IS NULL OR NOT (v_zone = ANY(v_svc.zones)) THEN
        RAISE EXCEPTION 'validation: invalid zone_id for service';
      END IF;
      SELECT z.complexity INTO v_complexity FROM public.zones z WHERE z.id = v_zone;
    END IF;

    IF concat_ws('/', v_svc.id, v_zone) = ANY(v_seen) THEN
      RAISE EXCEPTION 'validation: the same service is listed twice';
    END IF;
    v_seen := v_seen || concat_ws('/', v_svc.id, v_zone);

    service_id := v_svc.id;
    zone_id := v_zone;
    service_name := v_svc.name;
    price := GREATEST(v_svc.min_price, private.calc_work(v_svc.base_price, v_factor, v_complexity));
    minutes := private.calc_work(v_svc.base_minutes, v_factor, v_complexity);
    RETURN NEXT;
  END LOOP;
END;
$$;

-- Locks the order, refuses a service on a zone it does not belong to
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
  v_subtotal integer;
  v_minutes integer;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT private.is_demo_member(v_booking.demo_id) THEN
    RAISE EXCEPTION 'not_found: booking not found';
  END IF;
  IF p_discount_pct NOT BETWEEN 0 AND 30 THEN
    RAISE EXCEPTION 'validation: discount_pct must be 0..30';
  END IF;

  IF p_items IS NOT NULL THEN
    SELECT watch_class INTO v_watch_class FROM public.watches WHERE id = v_booking.watch_id;

    DELETE FROM public.booking_items WHERE booking_id = p_booking_id;
    INSERT INTO public.booking_items (
      demo_id, booking_id, service_id, zone_id, service_name, price, minutes
    )
    SELECT v_booking.demo_id, p_booking_id, i.service_id, i.zone_id, i.service_name, i.price, i.minutes
    FROM private.price_items(v_watch_class, p_items) i;

    SELECT sum(price)::integer, sum(minutes)::integer INTO v_subtotal, v_minutes
    FROM public.booking_items WHERE booking_id = p_booking_id;
  END IF;

  BEGIN
    UPDATE public.bookings
    SET subtotal = COALESCE(v_subtotal, subtotal),
        ends_at = CASE WHEN v_minutes IS NULL THEN ends_at
          ELSE private.compute_ends_at(starts_at, v_minutes) END,
        discount_pct = COALESCE(p_discount_pct, discount_pct),
        notes = COALESCE(trim(p_notes), notes)
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION 'slot_taken: updated duration overlaps watchmaker schedule';
  END;

  UPDATE public.demos SET revision = revision + 1 WHERE id = v_booking.demo_id;
  RETURN v_booking;
END;
$$;

CREATE FUNCTION private.marks_of(p_booking_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_array(x, y, kind, note) ORDER BY x, y, kind, note), '[]')
  FROM public.intake_marks WHERE booking_id = p_booking_id;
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
  v_before jsonb;
  v_after jsonb;
BEGIN
  SELECT demo_id INTO v_demo_id FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT private.is_demo_member(v_demo_id) THEN
    RAISE EXCEPTION 'not_found: booking not found';
  END IF;

  v_before := private.marks_of(p_booking_id);
  DELETE FROM public.intake_marks WHERE booking_id = p_booking_id;
  INSERT INTO public.intake_marks (demo_id, booking_id, x, y, kind, note)
  SELECT v_demo_id, p_booking_id, (m->>'x')::numeric(5,4), (m->>'y')::numeric(5,4),
    m->>'kind', COALESCE(trim(m->>'note'), '')
  FROM jsonb_array_elements(COALESCE(p_marks, '[]'::jsonb)) m;
  v_after := private.marks_of(p_booking_id);

  IF v_after <> v_before THEN
    PERFORM private.log_order_event(v_demo_id, p_booking_id, 'intake.recorded', 'workshop',
      jsonb_build_object('count', jsonb_array_length(v_after)));
  END IF;
  UPDATE public.demos SET revision = revision + 1 WHERE id = v_demo_id;
END;
$$;

REVOKE ALL ON FUNCTION private.generate_pair_code() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.protect_order_events() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.log_order_event(uuid, uuid, text, text, jsonb) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.on_booking_change() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.on_work_request_change() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.on_timing_change() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.backfill_order_events(uuid) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.seed_demo(uuid) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.seed_demo_visits(uuid) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.price_items(text, jsonb) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.marks_of(uuid) FROM public, anon, authenticated;
-- Calibre Studio — Migration 8: Safe retries, server-side reads and the public API

-- =============================================================================
-- 1. SAFE RETRIES (a lost response must not create a second order)
-- =============================================================================
CREATE TABLE private.booking_requests (
  demo_id uuid NOT NULL REFERENCES public.demos(id) ON DELETE CASCADE,
  key text NOT NULL,
  request_hash bytea NOT NULL,
  booking_id uuid REFERENCES public.bookings(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (demo_id, key)
);
CREATE INDEX idx_booking_requests_booking ON private.booking_requests (booking_id);
ALTER TABLE private.booking_requests ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.create_booking(p_demo_id uuid, p_payload jsonb)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_key text := NULLIF(trim(p_payload->>'idempotency_key'), '');
  v_payload jsonb := p_payload - 'idempotency_key';
  v_hash bytea := sha256(convert_to((p_payload - 'idempotency_key')::text, 'UTF8'));
  v_serial text;
  v_start timestamp;
  v_known private.booking_requests;
  v_booking public.bookings;
BEGIN
  IF NOT private.is_demo_member(p_demo_id) THEN
    RAISE EXCEPTION 'not_found: demo session not accessible';
  END IF;

  IF v_key IS NOT NULL THEN
    IF length(v_key) NOT BETWEEN 8 AND 100 THEN
      RAISE EXCEPTION 'validation: an idempotency key has 8 to 100 characters';
    END IF;
    -- A parallel request with the same key waits here until the first one ends
    INSERT INTO private.booking_requests (demo_id, key, request_hash)
    VALUES (p_demo_id, v_key, v_hash)
    ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN
      SELECT * INTO v_known FROM private.booking_requests
      WHERE demo_id = p_demo_id AND key = v_key;
      IF v_known.request_hash <> v_hash THEN
        RAISE EXCEPTION 'idempotency_conflict: this key was used for a different booking';
      END IF;
      SELECT * INTO v_booking FROM public.bookings WHERE id = v_known.booking_id;
      RETURN v_booking;
    END IF;
  END IF;

  v_serial := private.assert_serial(v_payload->>'watch_serial');
  v_start := (v_payload->>'starts_at')::timestamptz AT TIME ZONE 'UTC';
  IF v_start IS NULL OR v_start <> date_trunc('hour', v_start)
    OR extract(hour FROM v_start) NOT BETWEEN 10 AND 17 THEN
    RAISE EXCEPTION 'validation: starts_at must be a studio slot, a whole hour from 10:00 to 17:00 UTC';
  END IF;

  v_booking := private.create_booking_base(p_demo_id, v_payload);
  IF v_serial <> '' THEN
    UPDATE public.watches SET serial = v_serial WHERE id = v_booking.watch_id;
  END IF;
  IF v_key IS NOT NULL THEN
    UPDATE private.booking_requests SET booking_id = v_booking.id
    WHERE demo_id = p_demo_id AND key = v_key;
  END IF;
  RETURN v_booking;
END;
$$;

-- =============================================================================
-- 2. SERVER-SIDE READS
-- =============================================================================
ALTER TABLE public.watchmakers ADD COLUMN sort_order integer NOT NULL DEFAULT 0;
UPDATE public.watchmakers w SET sort_order = o.pos
FROM (VALUES ('henrik', 1), ('claire', 2), ('kenji', 3), ('marco', 4)) AS o(id, pos)
WHERE o.id = w.id;

-- Everything the interface shows, read at one moment. RLS applies: the caller's own rights.
CREATE FUNCTION public.get_snapshot(p_demo_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'demo', to_jsonb(d),
    'clients', (SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]') FROM public.clients x WHERE x.demo_id = d.id),
    'watches', (SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]') FROM public.watches x WHERE x.demo_id = d.id),
    'bookings', (SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]') FROM public.bookings x WHERE x.demo_id = d.id),
    'booking_items', (SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]') FROM public.booking_items x WHERE x.demo_id = d.id),
    'intake_marks', (SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]') FROM public.intake_marks x WHERE x.demo_id = d.id),
    'timing_readings', (SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]') FROM public.timing_readings x WHERE x.demo_id = d.id),
    'work_requests', (SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]') FROM public.work_requests x WHERE x.demo_id = d.id),
    'order_events', (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.id), '[]') FROM public.order_events x WHERE x.demo_id = d.id)
  )
  FROM public.demos d WHERE d.id = p_demo_id;
$$;

-- Same rules as getAvailableSlots() in src/domain/schedule.ts; a test compares both
CREATE FUNCTION public.get_slots(
  p_demo_id uuid, p_date date, p_minutes integer, p_watchmaker_id text DEFAULT 'any'
)
RETURNS TABLE (
  watchmaker_id text, available_watchmaker_ids text[], starts_at timestamptz, ends_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH slot AS (
    SELECT s.at AS starts_at, private.compute_ends_at(s.at, p_minutes) AS ends_at
    FROM (
      SELECT (p_date + make_interval(hours => h)) AT TIME ZONE 'UTC' AS at
      FROM generate_series(10, 17) h
    ) s
    WHERE s.at > now() AND p_minutes BETWEEN 1 AND 10000
  ), free AS (
    SELECT slot.starts_at, slot.ends_at, array_agg(w.id ORDER BY w.sort_order) AS ids
    FROM slot
    JOIN public.watchmakers w ON p_watchmaker_id IN ('any', w.id)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.demo_id = p_demo_id AND b.watchmaker_id = w.id AND b.status <> 'cancelled'
        AND tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(slot.starts_at, slot.ends_at, '[)')
    )
    GROUP BY slot.starts_at, slot.ends_at
  )
  SELECT ids[1], ids, starts_at, ends_at FROM free ORDER BY starts_at;
$$;

-- Same numbers as calculateWorkshopKpi() in src/domain/kpi.ts; a test compares both
CREATE FUNCTION public.workshop_report(p_demo_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH today AS (
    SELECT (now() AT TIME ZONE 'UTC')::date AS d
  ), delivered AS (
    SELECT b.total, (b.delivered_at AT TIME ZONE 'UTC')::date AS day
    FROM public.bookings b
    WHERE b.demo_id = p_demo_id AND b.status = 'delivered'
      AND b.delivered_at BETWEEN now() - interval '720 hours' AND now()
  ), sales AS (
    SELECT COALESCE(sum(total), 0)::integer AS revenue, count(*)::integer AS orders FROM delivered
  ), days AS (
    SELECT jsonb_agg(jsonb_build_object('date', g.day, 'revenue', g.revenue, 'orders', g.orders) ORDER BY g.day) AS list
    FROM (
      SELECT s::date AS day, COALESCE(sum(x.total), 0)::integer AS revenue, count(x.total)::integer AS orders
      FROM today, generate_series(today.d - 29, today.d, interval '1 day') s
      LEFT JOIN delivered x ON x.day = s::date
      GROUP BY s
    ) g
  ), bench AS (
    SELECT COALESCE(sum(GREATEST(0, floor(extract(epoch FROM
        LEAST(b.ends_at AT TIME ZONE 'UTC', s + interval '19 hours')
        - GREATEST(b.starts_at AT TIME ZONE 'UTC', s + interval '10 hours')) / 60))), 0)::integer AS booked
    FROM today, generate_series(today.d::timestamp, today.d + interval '6 days', interval '1 day') s
    JOIN public.bookings b ON b.demo_id = p_demo_id AND b.status <> 'cancelled'
  ), capacity AS (
    SELECT (count(*) * 7 * 540)::integer AS available FROM public.watchmakers
  )
  SELECT jsonb_build_object(
    'revenue_30d', sales.revenue,
    'delivered_30d', sales.orders,
    'average_ticket_30d', CASE WHEN sales.orders = 0 THEN 0
      ELSE (sales.revenue + sales.orders / 2) / sales.orders END,
    'active_orders', (
      SELECT count(*) FROM public.bookings b
      WHERE b.demo_id = p_demo_id AND b.status NOT IN ('delivered', 'cancelled')
    ),
    'booked_minutes_7d', bench.booked,
    'available_minutes_7d', capacity.available,
    'bench_load_7d_pct', LEAST(100, (bench.booked * 100 + capacity.available / 2) / capacity.available),
    'daily_revenue', days.list
  )
  FROM sales, days, bench, capacity;
$$;

GRANT EXECUTE ON FUNCTION private.compute_ends_at(timestamptz, integer) TO authenticated;
REVOKE ALL ON FUNCTION public.get_snapshot(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.get_slots(uuid, date, integer, text) FROM public, anon;
REVOKE ALL ON FUNCTION public.workshop_report(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_snapshot(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_slots(uuid, date, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.workshop_report(uuid) TO authenticated;

-- =============================================================================
-- 3. API KEYS (only a hash is stored) AND PER-KEY LIMITS
-- =============================================================================
CREATE TABLE private.api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_id uuid NOT NULL REFERENCES public.demos(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  scope text NOT NULL CHECK (scope IN ('read', 'write')),
  prefix text NOT NULL,
  key_hash bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX idx_api_keys_demo ON private.api_keys (demo_id);

CREATE TABLE private.api_usage (
  key_id uuid NOT NULL REFERENCES private.api_keys(id) ON DELETE CASCADE,
  minute timestamptz NOT NULL,
  hits integer NOT NULL,
  PRIMARY KEY (key_id, minute)
);
ALTER TABLE private.api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.api_usage ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION private.random_secret(p_prefix text)
RETURNS text
LANGUAGE sql
VOLATILE
SET search_path = ''
AS $$
  SELECT p_prefix || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;

-- The full key is returned once and cannot be read again
CREATE FUNCTION public.create_api_key(p_demo_id uuid, p_name text, p_scope text DEFAULT 'read')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_secret text := private.random_secret('clb_');
  v_key private.api_keys;
BEGIN
  IF NOT private.is_demo_member(p_demo_id) THEN
    RAISE EXCEPTION 'not_found: demo session not accessible';
  END IF;
  IF length(trim(COALESCE(p_name, ''))) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'validation: name the key in 1 to 60 characters';
  END IF;
  IF p_scope IS NULL OR p_scope NOT IN ('read', 'write') THEN
    RAISE EXCEPTION 'validation: scope must be read or write';
  END IF;
  -- Serialises key creation for this session, so the limit holds
  PERFORM 1 FROM public.demos WHERE id = p_demo_id FOR UPDATE;
  IF (SELECT count(*) FROM private.api_keys WHERE demo_id = p_demo_id AND revoked_at IS NULL) >= 5 THEN
    RAISE EXCEPTION 'validation: a session has at most 5 active keys';
  END IF;

  INSERT INTO private.api_keys (demo_id, user_id, name, scope, prefix, key_hash)
  VALUES (p_demo_id, (SELECT auth.uid()), trim(p_name), p_scope, left(v_secret, 12),
    sha256(convert_to(v_secret, 'UTF8')))
  RETURNING * INTO v_key;
  RETURN jsonb_build_object('id', v_key.id, 'name', v_key.name, 'scope', v_key.scope, 'key', v_secret);
END;
$$;

CREATE FUNCTION public.list_api_keys(p_demo_id uuid)
RETURNS TABLE (
  id uuid, name text, scope text, prefix text,
  created_at timestamptz, last_used_at timestamptz, revoked_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT k.id, k.name, k.scope, k.prefix, k.created_at, k.last_used_at, k.revoked_at
  FROM private.api_keys k
  WHERE k.demo_id = p_demo_id AND private.is_demo_member(p_demo_id)
  ORDER BY k.created_at;
$$;

CREATE FUNCTION public.revoke_api_key(p_key_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE private.api_keys k SET revoked_at = COALESCE(k.revoked_at, now())
  WHERE k.id = p_key_id AND private.is_demo_member(k.demo_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found: API key not found';
  END IF;
END;
$$;

-- =============================================================================
-- 4. ONE ENTRY POINT FOR THE HTTP GATEWAY
-- =============================================================================
CREATE FUNCTION private.order_json(p_booking public.bookings)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'number', p_booking.number,
    'status', p_booking.status,
    'starts_at', p_booking.starts_at,
    'ends_at', p_booking.ends_at,
    'handoff_mode', p_booking.handoff_mode,
    'watchmaker_id', p_booking.watchmaker_id,
    'client', (SELECT jsonb_build_object('name', c.name, 'phone', c.phone)
      FROM public.clients c WHERE c.id = p_booking.client_id),
    'watch', (SELECT jsonb_build_object('class', w.watch_class, 'brand', w.brand, 'model', w.model,
        'reference', w.reference, 'serial', w.serial)
      FROM public.watches w WHERE w.id = p_booking.watch_id),
    'items', (SELECT COALESCE(jsonb_agg(jsonb_build_object('service_id', i.service_id, 'zone_id', i.zone_id,
        'name', i.service_name, 'price', i.price, 'minutes', i.minutes) ORDER BY i.price DESC, i.service_id), '[]')
      FROM public.booking_items i WHERE i.booking_id = p_booking.id),
    'subtotal', p_booking.subtotal,
    'discount_pct', p_booking.discount_pct,
    'total', p_booking.total,
    'notes', p_booking.notes,
    'created_at', p_booking.created_at,
    'delivered_at', p_booking.delivered_at
  );
$$;

CREATE FUNCTION private.event_json(p_event public.order_events)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', p_event.id,
    'type', p_event.kind,
    'order', (SELECT b.number FROM public.bookings b WHERE b.id = p_event.booking_id),
    'actor', p_event.actor,
    'data', p_event.data,
    'created_at', p_event.created_at
  );
$$;

-- Runs one operation for a key that has already been checked
CREATE FUNCTION private.api_operation(p_demo_id uuid, p_operation text, p_args jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit integer := COALESCE((p_args->>'limit')::integer, 20);
  v_booking public.bookings;
  v_list jsonb;
  v_after_time timestamptz;
  v_after_number text;
BEGIN
  IF v_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'validation: limit must be 1 to 100';
  END IF;

  IF p_operation IN ('orders.get', 'orders.update', 'orders.events') THEN
    SELECT * INTO v_booking FROM public.bookings
    WHERE demo_id = p_demo_id AND number = p_args->>'number';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'not_found: no order with this number';
    END IF;
  END IF;

  CASE p_operation
  WHEN 'catalog.get' THEN
    RETURN jsonb_build_object('status', 200, 'body', jsonb_build_object(
      'currency', 'USD',
      'watch_classes', (SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name) ORDER BY caliber_factor)
        FROM public.watch_classes),
      'services', (SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name, 'scope', scope, 'zones', zones) ORDER BY id)
        FROM public.services),
      'watchmakers', (SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name, 'title', title) ORDER BY sort_order)
        FROM public.watchmakers)));

  WHEN 'quotes.create' THEN
    RETURN jsonb_build_object('status', 200, 'body', (
      SELECT jsonb_build_object('currency', 'USD', 'total', sum(i.price), 'minutes', sum(i.minutes),
        'items', jsonb_agg(to_jsonb(i)))
      FROM private.price_items(p_args->>'watch_class', p_args->'items') i));

  WHEN 'slots.list' THEN
    IF p_args->>'date' IS NULL OR COALESCE((p_args->>'minutes')::integer, 0) NOT BETWEEN 1 AND 10000 THEN
      RAISE EXCEPTION 'validation: date and minutes (1 to 10000) are required';
    END IF;
    SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.starts_at), '[]') INTO v_list
    FROM public.get_slots(p_demo_id, (p_args->>'date')::date, (p_args->>'minutes')::integer,
      COALESCE(p_args->>'watchmaker_id', 'any')) s;
    RETURN jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_list));

  WHEN 'orders.list' THEN
    IF p_args->>'cursor' IS NOT NULL THEN
      BEGIN
        v_list := convert_from(decode(p_args->>'cursor', 'base64'), 'UTF8')::jsonb;
        v_after_time := (v_list->>0)::timestamptz;
        v_after_number := v_list->>1;
      EXCEPTION WHEN data_exception THEN
        RAISE EXCEPTION 'validation: unknown cursor';
      END;
    END IF;
    SELECT COALESCE(jsonb_agg(private.order_json(b.row) ORDER BY b.created_at DESC, b.number DESC), '[]'),
      min(b.created_at), min(b.number) FILTER (WHERE b.last)
    INTO v_list, v_after_time, v_after_number
    FROM (
      SELECT o AS row, o.created_at, o.number,
        row_number() OVER (ORDER BY o.created_at DESC, o.number DESC) = v_limit AS last
      FROM public.bookings o
      WHERE o.demo_id = p_demo_id
        AND (p_args->>'status' IS NULL OR o.status = p_args->>'status')
        AND (v_after_time IS NULL OR (o.created_at, o.number) < (v_after_time, v_after_number))
      ORDER BY o.created_at DESC, o.number DESC
      LIMIT v_limit
    ) b;
    RETURN jsonb_build_object('status', 200, 'body', jsonb_build_object(
      'data', v_list,
      'next_cursor', CASE WHEN v_after_number IS NOT NULL THEN
        translate(encode(convert_to(jsonb_build_array(v_after_time, v_after_number)::text, 'UTF8'), 'base64'), E'\n', '')
      END));

  WHEN 'orders.get' THEN
    RETURN jsonb_build_object('status', 200, 'body', private.order_json(v_booking));

  WHEN 'orders.create' THEN
    v_booking := public.create_booking(p_demo_id, p_args);
    -- now() is the start of this transaction, so an older order is a replay
    RETURN jsonb_build_object(
      'status', CASE WHEN v_booking.created_at < now() THEN 200 ELSE 201 END,
      'replayed', v_booking.created_at < now(),
      'body', private.order_json(v_booking));

  WHEN 'orders.update' THEN
    IF NOT (p_args ?| ARRAY['status', 'discount_pct', 'notes']) THEN
      RAISE EXCEPTION 'validation: send status, discount_pct or notes';
    END IF;
    IF p_args ?| ARRAY['discount_pct', 'notes'] THEN
      v_booking := public.update_order(v_booking.id, (p_args->>'discount_pct')::integer, p_args->>'notes', NULL);
    END IF;
    IF p_args ? 'status' THEN
      IF p_args->>'status' IS NULL THEN
        RAISE EXCEPTION 'validation: status cannot be null';
      END IF;
      v_booking := public.set_status(v_booking.id, p_args->>'status');
    END IF;
    RETURN jsonb_build_object('status', 200, 'body', private.order_json(v_booking));

  WHEN 'orders.events', 'events.list' THEN
    SELECT COALESCE(jsonb_agg(private.event_json(e.row) ORDER BY e.id), '[]') INTO v_list
    FROM (
      SELECT o AS row, o.id FROM public.order_events o
      WHERE o.demo_id = p_demo_id
        AND (v_booking.id IS NULL OR o.booking_id = v_booking.id)
        AND o.id > COALESCE((p_args->>'after')::bigint, 0)
      ORDER BY o.id LIMIT v_limit
    ) e;
    RETURN jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_list));

  WHEN 'report.get' THEN
    RETURN jsonb_build_object('status', 200, 'body', public.workshop_report(p_demo_id));

  ELSE
    RAISE EXCEPTION 'not_found: unknown operation';
  END CASE;
END;
$$;

-- The gateway holds no privileged key: it calls this as "anon", and the API key decides everything.
-- The result carries the HTTP status, so a refused request is still counted against the limit.
CREATE FUNCTION public.api_call(p_key text, p_operation text, p_args jsonb DEFAULT '{}')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_limit CONSTANT integer := 60;
  v_minute timestamptz := date_trunc('minute', now());
  v_key private.api_keys;
  v_hits integer;
  v_rate jsonb;
  v_result jsonb;
  v_code text;
BEGIN
  SELECT k.* INTO v_key
  FROM private.api_keys k
  JOIN public.demos d ON d.id = k.demo_id
  WHERE k.key_hash = sha256(convert_to(COALESCE(p_key, ''), 'UTF8'))
    AND k.revoked_at IS NULL AND d.expires_at > now();
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 401, 'error', 'unauthorized',
      'message', 'The API key is missing, revoked or expired.');
  END IF;

  INSERT INTO private.api_usage AS u (key_id, minute, hits) VALUES (v_key.id, v_minute, 1)
  ON CONFLICT (key_id, minute) DO UPDATE SET hits = u.hits + 1
  RETURNING u.hits INTO v_hits;
  v_rate := jsonb_build_object('limit', c_limit, 'remaining', GREATEST(0, c_limit - v_hits),
    'reset', ceil(extract(epoch FROM v_minute + interval '1 minute' - now()))::integer);
  IF v_hits = 1 THEN
    DELETE FROM private.api_usage WHERE key_id = v_key.id AND minute < v_minute;
    UPDATE private.api_keys SET last_used_at = now() WHERE id = v_key.id;
  END IF;
  IF v_hits > c_limit THEN
    RETURN jsonb_build_object('status', 429, 'error', 'rate_limited', 'rate', v_rate,
      'message', 'Too many requests. Wait for the time in Retry-After.');
  END IF;
  IF v_key.scope = 'read' AND p_operation IN ('orders.create', 'orders.update') THEN
    RETURN jsonb_build_object('status', 403, 'error', 'forbidden', 'rate', v_rate,
      'message', 'This key can only read.');
  END IF;

  -- From here on the key acts as the person who created it, so the usual membership checks apply
  PERFORM set_config('request.jwt.claim.sub', v_key.user_id::text, true);
  PERFORM set_config('calibre.actor', 'api', true);
  BEGIN
    IF NOT private.is_demo_member(v_key.demo_id) THEN
      RAISE EXCEPTION 'not_found: session not accessible';
    END IF;
    v_result := private.api_operation(v_key.demo_id, p_operation, COALESCE(p_args, '{}'));
  EXCEPTION
    WHEN raise_exception THEN
      v_code := split_part(SQLERRM, ':', 1);
      IF v_code NOT IN ('validation', 'not_found', 'slot_taken', 'idempotency_conflict') THEN
        RAISE;
      END IF;
      v_result := jsonb_build_object(
        'status', CASE v_code WHEN 'validation' THEN 422 WHEN 'not_found' THEN 404 ELSE 409 END,
        'error', v_code, 'message', trim(substr(SQLERRM, length(v_code) + 2)));
    WHEN data_exception OR integrity_constraint_violation THEN
      v_result := jsonb_build_object('status', 422, 'error', 'validation',
        'message', 'A field has a value of the wrong type or outside its range.');
  END;
  PERFORM set_config('calibre.actor', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  RETURN v_result || jsonb_build_object('rate', v_rate);
END;
$$;

REVOKE ALL ON FUNCTION private.random_secret(text) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.order_json(public.bookings) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.event_json(public.order_events) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION private.api_operation(uuid, text, jsonb) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_api_key(uuid, text, text) FROM public, anon;
REVOKE ALL ON FUNCTION public.list_api_keys(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.revoke_api_key(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.api_call(text, text, jsonb) FROM public;
GRANT EXECUTE ON FUNCTION public.create_api_key(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_api_keys(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_api_key(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_call(text, text, jsonb) TO anon, authenticated;
-- Calibre Studio — Migration 9: Webhooks. Deliveries are queued in the same transaction as the event.

CREATE TABLE private.webhook_endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_id uuid NOT NULL REFERENCES public.demos(id) ON DELETE CASCADE,
  url text NOT NULL,
  secret text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_webhook_endpoints_demo ON private.webhook_endpoints (demo_id);

CREATE TABLE private.webhook_deliveries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  endpoint_id uuid NOT NULL REFERENCES private.webhook_endpoints(id) ON DELETE CASCADE,
  event_id bigint NOT NULL REFERENCES public.order_events(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_result text,
  UNIQUE (endpoint_id, event_id)
);
CREATE INDEX idx_webhook_deliveries_due ON private.webhook_deliveries (next_attempt_at) WHERE status = 'pending';
CREATE INDEX idx_webhook_deliveries_event ON private.webhook_deliveries (event_id);
ALTER TABLE private.webhook_endpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.webhook_deliveries ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION private.queue_webhooks()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO private.webhook_deliveries (endpoint_id, event_id)
  SELECT e.id, NEW.id FROM private.webhook_endpoints e WHERE e.demo_id = NEW.demo_id;
  RETURN NULL;
END;
$$;

-- Seeded history is not news, so nobody is notified about it
CREATE TRIGGER order_events_webhooks
  AFTER INSERT ON public.order_events
  FOR EACH ROW WHEN (current_setting('calibre.seeding', true) IS DISTINCT FROM 'backfill')
  EXECUTE FUNCTION private.queue_webhooks();

CREATE FUNCTION public.create_webhook(p_demo_id uuid, p_url text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_endpoint private.webhook_endpoints;
BEGIN
  IF NOT private.is_demo_member(p_demo_id) THEN
    RAISE EXCEPTION 'not_found: demo session not accessible';
  END IF;
  -- Public https hosts by name only: no addresses, ports, credentials or internal names
  IF p_url IS NULL OR length(p_url) > 500
    OR p_url !~ '^https://([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}(/[^[:space:]]*)?$'
    OR p_url ~ '^https://[^/]*\.(local|localhost|internal|lan|home|test)(/|$)' THEN
    RAISE EXCEPTION 'validation: use a public https address';
  END IF;
  PERFORM 1 FROM public.demos WHERE id = p_demo_id FOR UPDATE;
  IF (SELECT count(*) FROM private.webhook_endpoints WHERE demo_id = p_demo_id) >= 3 THEN
    RAISE EXCEPTION 'validation: a session has at most 3 webhooks';
  END IF;
  INSERT INTO private.webhook_endpoints (demo_id, url, secret)
  VALUES (p_demo_id, p_url, private.random_secret('whsec_'))
  RETURNING * INTO v_endpoint;
  RETURN jsonb_build_object('id', v_endpoint.id, 'url', v_endpoint.url, 'secret', v_endpoint.secret);
END;
$$;

CREATE FUNCTION public.list_webhooks(p_demo_id uuid)
RETURNS TABLE (id uuid, url text, created_at timestamptz, delivered bigint, pending bigint, failed bigint, last_result text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT e.id, e.url, e.created_at,
    count(*) FILTER (WHERE d.status = 'delivered'),
    count(*) FILTER (WHERE d.status = 'pending'),
    count(*) FILTER (WHERE d.status = 'failed'),
    (array_agg(d.last_result ORDER BY d.id DESC) FILTER (WHERE d.last_result IS NOT NULL))[1]
  FROM private.webhook_endpoints e
  LEFT JOIN private.webhook_deliveries d ON d.endpoint_id = e.id
  WHERE e.demo_id = p_demo_id AND private.is_demo_member(p_demo_id)
  GROUP BY e.id
  ORDER BY e.created_at;
$$;

CREATE FUNCTION public.delete_webhook(p_webhook_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM private.webhook_endpoints e
  WHERE e.id = p_webhook_id AND private.is_demo_member(e.demo_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found: webhook not found';
  END IF;
END;
$$;

-- Workers may run in parallel: SKIP LOCKED gives each its own rows, and the two-minute lease
-- returns the rows of a worker that crashed.
CREATE FUNCTION public.claim_webhook_deliveries(p_limit integer DEFAULT 20)
RETURNS TABLE (delivery_id bigint, attempt integer, url text, secret text, event jsonb)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH due AS (
    SELECT d.id FROM private.webhook_deliveries d
    WHERE d.status = 'pending' AND d.next_attempt_at <= now()
    ORDER BY d.id
    LIMIT LEAST(p_limit, 100)
    FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE private.webhook_deliveries d
    SET attempts = d.attempts + 1, next_attempt_at = now() + interval '2 minutes'
    FROM due WHERE d.id = due.id
    RETURNING d.*
  )
  SELECT c.id, c.attempts, e.url, e.secret, private.event_json(o)
  FROM claimed c
  JOIN private.webhook_endpoints e ON e.id = c.endpoint_id
  JOIN public.order_events o ON o.id = c.event_id
  ORDER BY c.id;
$$;

-- Retries after 1, 2, 4 … 64 minutes, then gives up. A late answer from an expired lease is ignored.
CREATE FUNCTION public.finish_webhook_delivery(
  p_delivery_id bigint, p_attempt integer, p_delivered boolean, p_result text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE private.webhook_deliveries
  SET status = CASE WHEN p_delivered THEN 'delivered' WHEN attempts >= 8 THEN 'failed' ELSE 'pending' END,
      next_attempt_at = now() + interval '1 minute' * (2 ^ LEAST(attempts - 1, 6)),
      last_result = left(p_result, 200)
  WHERE id = p_delivery_id AND attempts = p_attempt AND status = 'pending';
$$;

REVOKE ALL ON FUNCTION private.queue_webhooks() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_webhook(uuid, text) FROM public, anon;
REVOKE ALL ON FUNCTION public.list_webhooks(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.delete_webhook(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.claim_webhook_deliveries(integer) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.finish_webhook_delivery(bigint, integer, boolean, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_webhook(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_webhooks(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_webhook(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_webhook_deliveries(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_webhook_delivery(bigint, integer, boolean, text) TO service_role;

-- Every minute: wake the dispatcher, but only if something is due. Needs pg_cron, pg_net and
-- two Vault secrets, project_url and secret_key; without them nothing is sent.
CREATE FUNCTION private.wake_webhook_dispatcher()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_url text;
  v_key text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM private.webhook_deliveries WHERE status = 'pending' AND next_attempt_at <= now()
  ) OR to_regclass('vault.decrypted_secrets') IS NULL
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'pg_net') THEN
    RETURN;
  END IF;
  EXECUTE 'SELECT max(decrypted_secret) FILTER (WHERE name = ''project_url''),
                  max(decrypted_secret) FILTER (WHERE name = ''secret_key'')
           FROM vault.decrypted_secrets' INTO v_url, v_key;
  IF v_url IS NULL OR v_key IS NULL THEN
    RETURN;
  END IF;
  EXECUTE 'SELECT net.http_post(url := $1, headers := $2, body := ''{}''::jsonb)'
    USING v_url || '/functions/v1/webhooks',
      jsonb_build_object('Content-Type', 'application/json', 'apikey', v_key);
END;
$$;
REVOKE ALL ON FUNCTION private.wake_webhook_dispatcher() FROM public, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('calibre-webhooks', '* * * * *', 'SELECT private.wake_webhook_dispatcher()');
  END IF;
END;
$$;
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
-- Calibre Studio — Migration 11: one session on several devices, cleanup, indexes for cascades

-- The session a person joined last is the one they come back to after a reload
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

  -- Two tabs opened at once must not create two sessions
  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  SELECT d.* INTO v_demo
  FROM public.demos d
  JOIN private.demo_members m ON m.demo_id = d.id
  WHERE m.user_id = v_uid
    AND d.expires_at > now()
  ORDER BY m.joined_at DESC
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
  ON CONFLICT (demo_id, user_id) DO UPDATE SET joined_at = now();

  RETURN v_demo;
END;
$$;

-- Deleting an expired session cascades through these
CREATE INDEX idx_bookings_client ON public.bookings (client_id);
CREATE INDEX idx_bookings_watch ON public.bookings (watch_id);
CREATE INDEX idx_watches_client ON public.watches (client_id);
CREATE INDEX idx_intake_marks_booking ON public.intake_marks (booking_id);

-- Anonymous visitors who have not returned for a month (their sessions live for 24 hours)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'calibre-cleanup-anonymous-users',
      '45 3 * * *',
      $cron$DELETE FROM auth.users WHERE is_anonymous AND COALESCE(last_sign_in_at, created_at) < now() - interval '30 days'$cron$
    );
  END IF;
END;
$$;
-- Calibre Studio — Migration 12: The workshop moves an order to another time or watchmaker

ALTER TABLE public.order_events DROP CONSTRAINT order_events_kind_check;
ALTER TABLE public.order_events ADD CONSTRAINT order_events_kind_check CHECK (kind IN (
  'order.created', 'order.status_changed', 'order.rescheduled', 'order.reassigned', 'order.updated',
  'work.proposed', 'work.approved', 'work.declined', 'work.withdrawn',
  'intake.recorded', 'timing.recorded'
));

CREATE OR REPLACE FUNCTION private.on_booking_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM private.log_order_event(NEW.demo_id, NEW.id, 'order.created', 'client',
      jsonb_build_object('total', NEW.total, 'starts_at', NEW.starts_at));
    RETURN NULL;
  END IF;

  IF NEW.starts_at <> OLD.starts_at THEN
    PERFORM private.log_order_event(NEW.demo_id, NEW.id, 'order.rescheduled', 'client',
      jsonb_build_object('from', OLD.starts_at, 'to', NEW.starts_at));
  END IF;
  IF NEW.watchmaker_id <> OLD.watchmaker_id THEN
    PERFORM private.log_order_event(NEW.demo_id, NEW.id, 'order.reassigned', 'workshop',
      jsonb_build_object('from', OLD.watchmaker_id, 'to', NEW.watchmaker_id,
        'watchmaker', (SELECT name FROM public.watchmakers WHERE id = NEW.watchmaker_id)));
  END IF;
  IF NEW.total <> OLD.total OR NEW.discount_pct <> OLD.discount_pct THEN
    PERFORM private.log_order_event(NEW.demo_id, NEW.id, 'order.updated', 'workshop',
      jsonb_build_object(
        'from_total', OLD.total, 'to_total', NEW.total, 'discount_pct', NEW.discount_pct));
  END IF;
  IF NEW.status <> OLD.status THEN
    PERFORM private.log_order_event(NEW.demo_id, NEW.id, 'order.status_changed',
      CASE WHEN NEW.cancelled_by_client THEN 'client' ELSE 'workshop' END,
      jsonb_build_object('from', OLD.status, 'to', NEW.status));
  END IF;
  RETURN NULL;
END;
$$;

-- Overdue orders can be moved too: that is when the workshop needs it most
CREATE FUNCTION public.move_order(p_booking_id uuid, p_starts_at timestamptz, p_watchmaker_id text)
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
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT private.is_demo_member(v_booking.demo_id) THEN
    RAISE EXCEPTION 'not_found: booking not found';
  END IF;
  IF v_booking.status <> 'received' THEN
    RAISE EXCEPTION 'validation: only an order that has not been started can be moved';
  END IF;
  IF p_watchmaker_id IS NULL
    OR NOT EXISTS (SELECT 1 FROM public.watchmakers WHERE id = p_watchmaker_id) THEN
    RAISE EXCEPTION 'validation: choose a watchmaker from the list';
  END IF;
  IF p_starts_at IS NULL OR p_starts_at <= now()
    OR v_utc <> date_trunc('hour', v_utc)
    OR extract(hour FROM v_utc) NOT BETWEEN 10 AND 17 THEN
    RAISE EXCEPTION 'validation: choose a future studio slot';
  END IF;
  IF p_starts_at = v_booking.starts_at AND p_watchmaker_id = v_booking.watchmaker_id THEN
    RAISE EXCEPTION 'validation: the order is already planned this way';
  END IF;

  SELECT sum(minutes)::integer INTO v_minutes
  FROM public.booking_items WHERE booking_id = p_booking_id;

  -- The history trigger takes a changed time for the client's unless told otherwise
  PERFORM set_config('calibre.actor', 'workshop', true);
  BEGIN
    -- rescheduled_from is the "moved by client" notice; a time set by the workshop settles it
    UPDATE public.bookings
    SET rescheduled_from = CASE WHEN starts_at = p_starts_at THEN rescheduled_from END,
        starts_at = p_starts_at,
        watchmaker_id = p_watchmaker_id,
        ends_at = private.compute_ends_at(p_starts_at, v_minutes)
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION 'slot_taken: time slot is already booked for this watchmaker';
  END;
  PERFORM set_config('calibre.actor', '', true);

  UPDATE public.demos SET revision = revision + 1 WHERE id = v_booking.demo_id;
  RETURN v_booking;
END;
$$;

REVOKE ALL ON FUNCTION public.move_order(uuid, timestamptz, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.move_order(uuid, timestamptz, text) TO authenticated;

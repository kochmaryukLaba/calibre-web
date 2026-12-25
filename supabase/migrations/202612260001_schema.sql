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

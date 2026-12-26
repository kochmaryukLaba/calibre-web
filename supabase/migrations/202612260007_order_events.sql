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

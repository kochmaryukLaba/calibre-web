-- Calibre Studio — Migration 15: Staff roles and watch photos

-- Who a device is signed in as. NULL: a client, who can book, answer and cancel but not run the workshop.
ALTER TABLE private.demo_members
  ADD COLUMN role text CHECK (role IN ('owner', 'reception', 'watchmaker')),
  ADD COLUMN watchmaker_id text REFERENCES public.watchmakers(id),
  ADD CONSTRAINT demo_members_watchmaker CHECK ((role IS NOT DISTINCT FROM 'watchmaker') = (watchmaker_id IS NOT NULL));

CREATE FUNCTION private.staff_of(p_demo_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('role', m.role, 'watchmaker_id', m.watchmaker_id)
  FROM private.demo_members m
  WHERE m.demo_id = p_demo_id AND m.user_id = (SELECT auth.uid()) AND m.role IS NOT NULL;
$$;

-- desk: owner and front desk. bench: owner and the watchmaker of the order. order: all three.
-- src/domain/staff.ts holds the same rules; supabase/tests/contract.test.ts compares the two.
CREATE FUNCTION private.assert_staff(p_booking_id uuid, p_permission text)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_booking public.bookings;
  v_staff jsonb;
  v_role text;
BEGIN
  -- API keys have scopes of their own and only an owner can create one
  IF current_setting('calibre.actor', true) = 'api' THEN
    RETURN;
  END IF;
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  v_staff := private.staff_of(v_booking.demo_id);
  v_role := v_staff->>'role';
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'forbidden: sign in to the workshop first';
  END IF;
  IF v_role = 'owner'
    OR (v_role = 'reception' AND p_permission IN ('desk', 'order'))
    OR (v_role = 'watchmaker' AND p_permission IN ('bench', 'order')
      AND v_staff->>'watchmaker_id' = v_booking.watchmaker_id) THEN
    RETURN;
  END IF;
  RAISE EXCEPTION 'forbidden: this role cannot do that';
END;
$$;

CREATE FUNCTION private.assert_owner(p_demo_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF private.staff_of(p_demo_id)->>'role' IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'forbidden: only the owner can do that';
  END IF;
END;
$$;

-- The demo has no passwords: anybody in the session may choose who they are
CREATE FUNCTION public.sign_in_staff(p_demo_id uuid, p_role text, p_watchmaker_id text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_demo_member(p_demo_id) THEN
    RAISE EXCEPTION 'not_found: demo session not accessible';
  END IF;
  IF p_role IS NULL OR p_role NOT IN ('owner', 'reception', 'watchmaker')
    OR (p_role = 'watchmaker') <> (p_watchmaker_id IS NOT NULL)
    OR (p_watchmaker_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.watchmakers WHERE id = p_watchmaker_id)) THEN
    RAISE EXCEPTION 'validation: choose a person from the list';
  END IF;
  UPDATE private.demo_members SET role = p_role, watchmaker_id = p_watchmaker_id
  WHERE demo_id = p_demo_id AND user_id = (SELECT auth.uid());
END;
$$;

CREATE FUNCTION public.sign_out_staff(p_demo_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE private.demo_members SET role = NULL, watchmaker_id = NULL
  WHERE demo_id = p_demo_id AND user_id = (SELECT auth.uid());
$$;

-- Pictures live in the database, so they expire together with their session.
-- The browser shrinks them first; asset names a picture that ships with the site.
CREATE TABLE public.order_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_id uuid NOT NULL REFERENCES public.demos(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  stage text NOT NULL CHECK (stage IN ('intake', 'bench', 'finished')),
  caption text NOT NULL DEFAULT '' CHECK (length(caption) <= 120),
  asset text CHECK (asset ~ '^[a-z0-9-]{1,40}$'),
  image bytea CHECK (octet_length(image) BETWEEN 100 AND 204800),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((asset IS NULL) <> (image IS NULL))
);
ALTER TABLE public.order_photos ALTER COLUMN image SET STORAGE EXTERNAL;
CREATE INDEX idx_order_photos_demo ON public.order_photos (demo_id);
CREATE INDEX idx_order_photos_booking ON public.order_photos (booking_id);

ALTER TABLE public.order_photos ENABLE ROW LEVEL SECURITY;
CREATE POLICY demo_select_order_photos ON public.order_photos
  FOR SELECT TO authenticated USING (private.is_demo_member(demo_id));
REVOKE ALL ON public.order_photos FROM public, anon, authenticated;
GRANT SELECT ON public.order_photos TO authenticated;

CREATE FUNCTION public.add_photo(p_booking_id uuid, p_stage text, p_caption text, p_image text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_booking public.bookings;
  v_image bytea;
  v_id uuid;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR NOT private.is_demo_member(v_booking.demo_id) THEN
    RAISE EXCEPTION 'not_found: booking not found';
  END IF;
  PERFORM private.assert_staff(p_booking_id, 'order');
  IF v_booking.status IN ('delivered', 'cancelled') THEN
    RAISE EXCEPTION 'validation: photos of a closed order cannot be changed';
  END IF;
  IF p_stage IS NULL OR p_stage NOT IN ('intake', 'bench', 'finished')
    OR length(trim(COALESCE(p_caption, ''))) > 120 THEN
    RAISE EXCEPTION 'validation: choose a stage and keep the caption within 120 characters';
  END IF;
  IF p_image IS NULL OR length(p_image) > 280000 THEN
    RAISE EXCEPTION 'validation: the photo is too large';
  END IF;
  BEGIN
    v_image := decode(p_image, 'base64');
  EXCEPTION WHEN invalid_parameter_value THEN
    RAISE EXCEPTION 'validation: the photo could not be read';
  END;
  IF octet_length(v_image) NOT BETWEEN 100 AND 204800 OR substring(v_image FROM 1 FOR 3) <> '\xffd8ff'::bytea THEN
    RAISE EXCEPTION 'validation: the photo must be a JPEG of up to 200 KB';
  END IF;

  -- One upload at a time per session, so the limits hold
  PERFORM 1 FROM public.demos WHERE id = v_booking.demo_id FOR UPDATE;
  IF (SELECT count(*) FROM public.order_photos WHERE booking_id = p_booking_id) >= 12
    OR (SELECT count(*) FROM public.order_photos WHERE demo_id = v_booking.demo_id AND image IS NOT NULL) >= 24 THEN
    RAISE EXCEPTION 'validation: a demo keeps up to 12 photos per order and 24 in total';
  END IF;
  -- Sessions of all visitors share one small database
  IF pg_total_relation_size('public.order_photos') > 200 * 1024 * 1024 THEN
    RAISE EXCEPTION 'validation: the demo has no room for more photos today';
  END IF;

  INSERT INTO public.order_photos (demo_id, booking_id, stage, caption, image, created_at)
  VALUES (v_booking.demo_id, p_booking_id, p_stage, trim(COALESCE(p_caption, '')), v_image, clock_timestamp())
  RETURNING id INTO v_id;
  UPDATE public.demos SET revision = revision + 1 WHERE id = v_booking.demo_id;
  RETURN v_id;
END;
$$;

CREATE FUNCTION public.remove_photo(p_photo_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_photo record;
BEGIN
  SELECT p.demo_id, p.booking_id, b.status INTO v_photo
  FROM public.order_photos p JOIN public.bookings b ON b.id = p.booking_id
  WHERE p.id = p_photo_id;
  IF NOT FOUND OR NOT private.is_demo_member(v_photo.demo_id) THEN
    RAISE EXCEPTION 'not_found: photo not found';
  END IF;
  PERFORM private.assert_staff(v_photo.booking_id, 'order');
  IF v_photo.status IN ('delivered', 'cancelled') THEN
    RAISE EXCEPTION 'validation: photos of a closed order cannot be changed';
  END IF;
  DELETE FROM public.order_photos WHERE id = p_photo_id;
  UPDATE public.demos SET revision = revision + 1 WHERE id = v_photo.demo_id;
END;
$$;

-- The snapshot lists photos without the pictures; each picture is asked for once
CREATE FUNCTION public.get_photo(p_photo_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT translate(encode(p.image, 'base64'), E'\n', '') FROM public.order_photos p WHERE p.id = p_photo_id;
$$;

-- The same list as SEED_PHOTOS in src/data/seed.ts
CREATE FUNCTION private.seed_demo_photos(p_demo_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.order_photos (demo_id, booking_id, stage, asset, caption, created_at)
  SELECT p_demo_id, b.id, p.stage, p.asset, p.caption,
    LEAST(b.starts_at + make_interval(mins => p.minute), now() - interval '1 hour' + make_interval(secs => p.minute))
  FROM (VALUES
    ('CS-1035', 'intake', 'orbit-arrival', 'Front, on arrival', 10),
    ('CS-1035', 'intake', 'orbit-back', 'Case back before opening', 12),
    ('CS-1035', 'bench', 'orbit-open', 'Case open, movement out', 95),
    ('CS-1036', 'intake', 'slimline-arrival', 'Front, on arrival', 10),
    ('CS-1036', 'bench', 'slimline-open', 'Dial off, movement ready for cleaning', 70),
    ('CS-1039', 'intake', 'deepwater-arrival', 'Front, on arrival', 10),
    ('CS-1039', 'bench', 'deepwater-open', 'New gaskets before closing', 60),
    ('CS-1039', 'finished', 'deepwater-finished', 'After the pressure test', 130),
    ('CS-1031', 'intake', 'abyssal-arrival', 'Front, on arrival', 10),
    ('CS-1031', 'finished', 'abyssal-finished', 'Ready for handover', 400)
  ) AS p(number, stage, asset, caption, minute)
  JOIN public.bookings b ON b.demo_id = p_demo_id AND b.number = p.number;
$$;

CREATE OR REPLACE FUNCTION private.seed_demo(p_demo_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM set_config('calibre.seeding', 'on', true);
  PERFORM private.seed_demo_visits(p_demo_id);
  PERFORM private.seed_demo_history(p_demo_id);
  PERFORM private.seed_demo_photos(p_demo_id);
  PERFORM set_config('calibre.seeding', 'backfill', true);
  PERFORM private.backfill_order_events(p_demo_id);
  PERFORM set_config('calibre.seeding', 'off', true);
END;
$$;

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
    'order_events', (SELECT COALESCE(jsonb_agg(to_jsonb(r.*) ORDER BY r.id), '[]') FROM public.order_events r WHERE r.demo_id = d.id),
    'photos', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', r.id, 'booking_id', r.booking_id, 'stage', r.stage, 'caption', r.caption,
        'asset', r.asset, 'created_at', r.created_at) ORDER BY r.created_at, r.id), '[]')
      FROM public.order_photos r WHERE r.demo_id = d.id),
    'staff', private.staff_of(d.id)
  )
  FROM public.demos d WHERE d.id = p_demo_id;
$$;

-- The functions below are unchanged except for the check of the role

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
  -- A client cancelling through cancel_booking comes through here too
  IF NOT (p_status = 'cancelled' AND v_booking.cancelled_by_client) THEN
    PERFORM private.assert_staff(p_booking_id, CASE p_status WHEN 'cancelled' THEN 'desk' ELSE 'order' END);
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

CREATE OR REPLACE FUNCTION public.move_order(p_booking_id uuid, p_starts_at timestamptz, p_watchmaker_id text)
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
  PERFORM private.assert_staff(p_booking_id, 'desk');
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
  PERFORM private.assert_staff(p_booking_id, 'desk');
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
  PERFORM private.assert_staff(p_booking_id, 'order');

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

CREATE OR REPLACE FUNCTION public.set_watch_serial(p_booking_id uuid, p_serial text)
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
  PERFORM private.assert_staff(p_booking_id, 'order');
  UPDATE public.watches SET serial = private.assert_serial(p_serial)
  WHERE id = v_booking.watch_id;
  UPDATE public.demos SET revision = revision + 1 WHERE id = v_booking.demo_id;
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
  PERFORM private.assert_staff(p_booking_id, 'bench');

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

CREATE OR REPLACE FUNCTION public.propose_work(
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
  PERFORM private.assert_staff(p_booking_id, 'bench');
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

CREATE OR REPLACE FUNCTION public.withdraw_work(p_request_id uuid)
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
  PERFORM private.assert_staff(
    (SELECT booking_id FROM public.work_requests WHERE id = p_request_id), 'bench');

  UPDATE public.work_requests
  SET status = 'withdrawn', decided_at = now()
  WHERE id = p_request_id AND status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'validation: this request has already been answered or withdrawn';
  END IF;

  UPDATE public.demos SET revision = revision + 1 WHERE id = v_demo_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_api_key(p_demo_id uuid, p_name text, p_scope text DEFAULT 'read')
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
  PERFORM private.assert_owner(p_demo_id);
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

CREATE OR REPLACE FUNCTION public.create_webhook(p_demo_id uuid, p_url text)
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
  PERFORM private.assert_owner(p_demo_id);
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

CREATE OR REPLACE FUNCTION public.revoke_api_key(p_key_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE private.api_keys k SET revoked_at = COALESCE(k.revoked_at, now())
  WHERE k.id = p_key_id AND private.is_demo_member(k.demo_id)
    AND private.staff_of(k.demo_id)->>'role' = 'owner';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found: API key not found';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_webhook(p_webhook_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM private.webhook_endpoints e
  WHERE e.id = p_webhook_id AND private.is_demo_member(e.demo_id)
    AND private.staff_of(e.demo_id)->>'role' = 'owner';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found: webhook not found';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION private.staff_of(uuid), private.assert_staff(uuid, text), private.assert_owner(uuid),
  private.seed_demo_photos(uuid) FROM public, anon, authenticated;
-- get_snapshot runs with the rights of the visitor
GRANT EXECUTE ON FUNCTION private.staff_of(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.sign_in_staff(uuid, text, text), public.sign_out_staff(uuid),
  public.add_photo(uuid, text, text, text), public.remove_photo(uuid), public.get_photo(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.sign_in_staff(uuid, text, text), public.sign_out_staff(uuid),
  public.add_photo(uuid, text, text, text), public.remove_photo(uuid), public.get_photo(uuid) TO authenticated;

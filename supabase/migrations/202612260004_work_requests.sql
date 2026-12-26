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

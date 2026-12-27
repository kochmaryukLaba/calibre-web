-- Calibre Studio — Migration 14: An order remembers the watch finish the client picked

-- Only the shape is checked: the list of finishes belongs to the 3D view and grows with it
ALTER TABLE public.watches
  ADD COLUMN finish text NOT NULL DEFAULT '' CHECK (finish ~ '^[a-z0-9_]{0,40}$');

-- The same function as in migration 8, plus watch_finish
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
  v_finish text := COALESCE(p_payload->>'watch_finish', '');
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
  IF v_finish !~ '^[a-z0-9_]{0,40}$' THEN
    RAISE EXCEPTION 'validation: unknown watch finish';
  END IF;
  v_start := (v_payload->>'starts_at')::timestamptz AT TIME ZONE 'UTC';
  IF v_start IS NULL OR v_start <> date_trunc('hour', v_start)
    OR extract(hour FROM v_start) NOT BETWEEN 10 AND 17 THEN
    RAISE EXCEPTION 'validation: starts_at must be a studio slot, a whole hour from 10:00 to 17:00 UTC';
  END IF;

  v_booking := private.create_booking_base(p_demo_id, v_payload);
  IF v_serial <> '' OR v_finish <> '' THEN
    UPDATE public.watches SET serial = v_serial, finish = v_finish WHERE id = v_booking.watch_id;
  END IF;
  IF v_key IS NOT NULL THEN
    UPDATE private.booking_requests SET booking_id = v_booking.id
    WHERE demo_id = p_demo_id AND key = v_key;
  END IF;
  RETURN v_booking;
END;
$$;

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

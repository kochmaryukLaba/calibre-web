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

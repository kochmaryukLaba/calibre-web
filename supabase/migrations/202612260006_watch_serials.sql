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

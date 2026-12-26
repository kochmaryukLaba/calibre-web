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

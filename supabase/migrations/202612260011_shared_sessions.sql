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

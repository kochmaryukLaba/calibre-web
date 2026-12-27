-- Uploads were limited by the size of the table on disk. Deleted photos leave
-- free space inside it, so after a busy day uploads could stay refused although
-- there was room. The limit now counts the photos that are really stored.
CREATE FUNCTION private.stored_photo_bytes()
RETURNS bigint
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(sum(octet_length(image)), 0)::bigint FROM public.order_photos;
$$;
REVOKE ALL ON FUNCTION private.stored_photo_bytes() FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.add_photo(p_booking_id uuid, p_stage text, p_caption text, p_image text)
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
  IF private.stored_photo_bytes() > 200 * 1024 * 1024 THEN
    RAISE EXCEPTION 'validation: the demo has no room for more photos today';
  END IF;

  INSERT INTO public.order_photos (demo_id, booking_id, stage, caption, image, created_at)
  VALUES (v_booking.demo_id, p_booking_id, p_stage, trim(COALESCE(p_caption, '')), v_image, clock_timestamp())
  RETURNING id INTO v_id;
  UPDATE public.demos SET revision = revision + 1 WHERE id = v_booking.demo_id;
  RETURN v_id;
END;
$$;

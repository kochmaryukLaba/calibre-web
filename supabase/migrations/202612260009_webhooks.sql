-- Calibre Studio — Migration 9: Webhooks. Deliveries are queued in the same transaction as the event.

CREATE TABLE private.webhook_endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_id uuid NOT NULL REFERENCES public.demos(id) ON DELETE CASCADE,
  url text NOT NULL,
  secret text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_webhook_endpoints_demo ON private.webhook_endpoints (demo_id);

CREATE TABLE private.webhook_deliveries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  endpoint_id uuid NOT NULL REFERENCES private.webhook_endpoints(id) ON DELETE CASCADE,
  event_id bigint NOT NULL REFERENCES public.order_events(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_result text,
  UNIQUE (endpoint_id, event_id)
);
CREATE INDEX idx_webhook_deliveries_due ON private.webhook_deliveries (next_attempt_at) WHERE status = 'pending';
CREATE INDEX idx_webhook_deliveries_event ON private.webhook_deliveries (event_id);
ALTER TABLE private.webhook_endpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.webhook_deliveries ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION private.queue_webhooks()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO private.webhook_deliveries (endpoint_id, event_id)
  SELECT e.id, NEW.id FROM private.webhook_endpoints e WHERE e.demo_id = NEW.demo_id;
  RETURN NULL;
END;
$$;

-- Seeded history is not news, so nobody is notified about it
CREATE TRIGGER order_events_webhooks
  AFTER INSERT ON public.order_events
  FOR EACH ROW WHEN (current_setting('calibre.seeding', true) IS DISTINCT FROM 'backfill')
  EXECUTE FUNCTION private.queue_webhooks();

CREATE FUNCTION public.create_webhook(p_demo_id uuid, p_url text)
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

CREATE FUNCTION public.list_webhooks(p_demo_id uuid)
RETURNS TABLE (id uuid, url text, created_at timestamptz, delivered bigint, pending bigint, failed bigint, last_result text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT e.id, e.url, e.created_at,
    count(*) FILTER (WHERE d.status = 'delivered'),
    count(*) FILTER (WHERE d.status = 'pending'),
    count(*) FILTER (WHERE d.status = 'failed'),
    (array_agg(d.last_result ORDER BY d.id DESC) FILTER (WHERE d.last_result IS NOT NULL))[1]
  FROM private.webhook_endpoints e
  LEFT JOIN private.webhook_deliveries d ON d.endpoint_id = e.id
  WHERE e.demo_id = p_demo_id AND private.is_demo_member(p_demo_id)
  GROUP BY e.id
  ORDER BY e.created_at;
$$;

CREATE FUNCTION public.delete_webhook(p_webhook_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM private.webhook_endpoints e
  WHERE e.id = p_webhook_id AND private.is_demo_member(e.demo_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found: webhook not found';
  END IF;
END;
$$;

-- Workers may run in parallel: SKIP LOCKED gives each its own rows, and the two-minute lease
-- returns the rows of a worker that crashed.
CREATE FUNCTION public.claim_webhook_deliveries(p_limit integer DEFAULT 20)
RETURNS TABLE (delivery_id bigint, attempt integer, url text, secret text, event jsonb)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH due AS (
    SELECT d.id FROM private.webhook_deliveries d
    WHERE d.status = 'pending' AND d.next_attempt_at <= now()
    ORDER BY d.id
    LIMIT LEAST(p_limit, 100)
    FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE private.webhook_deliveries d
    SET attempts = d.attempts + 1, next_attempt_at = now() + interval '2 minutes'
    FROM due WHERE d.id = due.id
    RETURNING d.*
  )
  SELECT c.id, c.attempts, e.url, e.secret, private.event_json(o)
  FROM claimed c
  JOIN private.webhook_endpoints e ON e.id = c.endpoint_id
  JOIN public.order_events o ON o.id = c.event_id
  ORDER BY c.id;
$$;

-- Retries after 1, 2, 4 … 64 minutes, then gives up. A late answer from an expired lease is ignored.
CREATE FUNCTION public.finish_webhook_delivery(
  p_delivery_id bigint, p_attempt integer, p_delivered boolean, p_result text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE private.webhook_deliveries
  SET status = CASE WHEN p_delivered THEN 'delivered' WHEN attempts >= 8 THEN 'failed' ELSE 'pending' END,
      next_attempt_at = now() + interval '1 minute' * (2 ^ LEAST(attempts - 1, 6)),
      last_result = left(p_result, 200)
  WHERE id = p_delivery_id AND attempts = p_attempt AND status = 'pending';
$$;

REVOKE ALL ON FUNCTION private.queue_webhooks() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_webhook(uuid, text) FROM public, anon;
REVOKE ALL ON FUNCTION public.list_webhooks(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.delete_webhook(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.claim_webhook_deliveries(integer) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.finish_webhook_delivery(bigint, integer, boolean, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_webhook(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_webhooks(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_webhook(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_webhook_deliveries(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_webhook_delivery(bigint, integer, boolean, text) TO service_role;

-- Every minute: wake the dispatcher, but only if something is due. Needs pg_cron, pg_net and
-- two Vault secrets, project_url and secret_key; without them nothing is sent.
CREATE FUNCTION private.wake_webhook_dispatcher()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_url text;
  v_key text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM private.webhook_deliveries WHERE status = 'pending' AND next_attempt_at <= now()
  ) OR to_regclass('vault.decrypted_secrets') IS NULL
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'pg_net') THEN
    RETURN;
  END IF;
  EXECUTE 'SELECT max(decrypted_secret) FILTER (WHERE name = ''project_url''),
                  max(decrypted_secret) FILTER (WHERE name = ''secret_key'')
           FROM vault.decrypted_secrets' INTO v_url, v_key;
  IF v_url IS NULL OR v_key IS NULL THEN
    RETURN;
  END IF;
  EXECUTE 'SELECT net.http_post(url := $1, headers := $2, body := ''{}''::jsonb)'
    USING v_url || '/functions/v1/webhooks',
      jsonb_build_object('Content-Type', 'application/json', 'apikey', v_key);
END;
$$;
REVOKE ALL ON FUNCTION private.wake_webhook_dispatcher() FROM public, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('calibre-webhooks', '* * * * *', 'SELECT private.wake_webhook_dispatcher()');
  END IF;
END;
$$;

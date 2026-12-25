-- Calibre Studio — Migration 3: Realtime (demos only) & pg_cron session cleanup

-- Subscribe Realtime ONLY to public.demos (revision bumps trigger client snapshot reloads)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'demos'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.demos;
    END IF;
  END IF;
END;
$$;

-- Hourly cleanup of expired demo sessions via pg_cron (when enabled in Supabase)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'calibre-cleanup-expired-demos',
      '15 * * * *',
      $cron$DELETE FROM public.demos WHERE expires_at < now();$cron$
    );
  END IF;
END;
$$;

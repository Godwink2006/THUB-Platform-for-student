-- Enable the Postgres Changes channels used by student Notifications, Books,
-- Announcements, Academics photos, and dashboard attendance.
-- Safe to run more than once in the Supabase SQL Editor.
DO $setup_realtime_publication$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'notifications', 'books', 'announcements', 'profiles', 'schools',
    'attendance_records', 'academic_years'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = table_name
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', table_name);
    END IF;
  END LOOP;
END;
$setup_realtime_publication$;

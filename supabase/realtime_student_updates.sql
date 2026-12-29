-- Enable the Postgres Changes channels used by student Notifications, Books,
-- Announcements, Academics photos, Report Cards, Profile/School access, and
-- Dashboard/Historical updates.
-- Safe to run more than once in the Supabase SQL Editor.
DO $setup_realtime_publication$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'notifications',
    'books',
    'book_borrowings',
    'announcements',
    'profiles',
    'schools',
    'attendance_records',
    'academic_years',
    'student_enrollments',
    'student_report_cards',
    'historical_academic_summaries',
    'historical_subject_results',
    'grade_records',
    'grades',
    'student_fees'
  ] LOOP
    IF to_regclass(format('public.%I', table_name)) IS NOT NULL
      AND NOT EXISTS (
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

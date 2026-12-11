

begin;

with resolved_periods as (
  select
    history.ctid as history_ctid,
    period_row.name as period_name,
    nullif(pg_catalog.btrim(period_row.start_time::text), '') as period_start_time,
    nullif(pg_catalog.btrim(period_row.end_time::text), '') as period_end_time
  from public.student_transfer_history as history
  left join public.attendance_records as attendance_record
    on attendance_record.id::text = history.source_record_id
   and attendance_record.school_id = history.source_school_id
  left join public.attendance as attendance_row
    on attendance_row.id = coalesce(
      case
        when coalesce(history.record_snapshot->>'attendance_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then (history.record_snapshot->>'attendance_id')::uuid
      end,
      attendance_record.attendance_id
    )
   and attendance_row.school_id = history.source_school_id
  left join public.periods as period_row
    on period_row.id = coalesce(
      case
        when coalesce(history.record_snapshot->>'period_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then (history.record_snapshot->>'period_id')::uuid
      end,
      attendance_row.period_id
    )
   and period_row.school_id = history.source_school_id
  where lower(coalesce(history.record_type, '')) = 'attendance'
    and (
      nullif(pg_catalog.btrim(period_row.start_time::text), '') is not null
      or nullif(pg_catalog.btrim(period_row.end_time::text), '') is not null
    )
    and (
      nullif(pg_catalog.btrim(history.record_snapshot->>'period_start_time'), '') is null
      or nullif(pg_catalog.btrim(history.record_snapshot->>'period_end_time'), '') is null
    )
)
update public.student_transfer_history as history
set record_snapshot = history.record_snapshot || pg_catalog.jsonb_strip_nulls(
  pg_catalog.jsonb_build_object(
    'period_name',
    coalesce(nullif(pg_catalog.btrim(history.record_snapshot->>'period_name'), ''), resolved.period_name),
    'period_start_time',
    coalesce(nullif(pg_catalog.btrim(history.record_snapshot->>'period_start_time'), ''), resolved.period_start_time),
    'period_end_time',
    coalesce(nullif(pg_catalog.btrim(history.record_snapshot->>'period_end_time'), ''), resolved.period_end_time)
  )
)
from resolved_periods as resolved
where history.ctid = resolved.history_ctid;

commit;

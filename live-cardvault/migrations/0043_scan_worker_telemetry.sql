-- 0043_scan_worker_telemetry.sql
-- Persist the metadata already produced by the dedicated scan worker.
-- This does not change matching thresholds or candidate ranking.

create or replace function public.complete_scan(
  p_session_id uuid,
  p_card_id uuid,
  p_confidence numeric,
  p_candidates jsonb,
  p_status text default 'done',
  p_ocr_text text default null,
  p_ocr_verified boolean default false
)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  perform public.assert_scan_worker();

  if p_status not in ('done', 'failed') then
    raise exception 'invalid scan completion status' using errcode = '22023';
  end if;

  update public.scan_sessions
     set identified_card_id = p_card_id,
         confidence = p_confidence,
         candidates = coalesce(p_candidates, '{}'::jsonb),
         status = p_status,
         ocr_text = p_ocr_text,
         ocr_verified = coalesce(p_ocr_verified, false),
         ocr_fields = p_candidates -> 'ocr',
         match_margin = case
           when jsonb_typeof(p_candidates -> 'margin') = 'number'
             then (p_candidates ->> 'margin')::numeric
           else null
         end,
         model_version = nullif(p_candidates ->> 'model', ''),
         processing_error = null,
         completed_at = now()
   where id = p_session_id
     and status = 'processing';

  return found;
end
$function$;

create or replace function public.fail_scan(
  p_session_id uuid,
  p_error text default null
)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  perform public.assert_scan_worker();

  update public.scan_sessions
     set status = 'failed',
         processing_error = left(nullif(btrim(p_error), ''), 500),
         completed_at = now(),
         candidates = case
           when p_error is null then candidates
           else jsonb_build_object('error', left(p_error, 500))
         end
   where id = p_session_id
     and status in ('pending', 'processing');

  return found;
end
$function$;

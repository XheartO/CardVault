-- CardVault — Dec 4, 2026: scan-worker lockdown, STEP 2 (safe while the OLD worker runs).
-- RECONSTRUCTED Dec 4, 2026 from the live database definitions (the original
-- step2_allow_worker_user.sql lived in /tmp/worker-fix, wiped by a VM replacement).
-- The worker signs in as its own dedicated user (cardvault-worker@example.invalid); the four queue
-- RPCs enforce it in-DB via assert_scan_worker(). The old worker keeps working
-- after this step because anon EXECUTE is still present until step 4.
-- PREREQUISITE: the worker auth user must already exist (auto-confirmed, created
-- via the Supabase dashboard or by SQL mirroring the uploader user; see AGENTS.md
-- for the GoTrue 500 pitfalls). Do NOT put the worker password in this file.
-- Idempotent: safe to re-run.

do $$ begin
  if not exists (select 1 from auth.users where email = 'cardvault-worker@example.invalid') then
    raise exception 'Create the worker user first (cardvault-worker@example.invalid)';
  end if;
end $$;

CREATE OR REPLACE FUNCTION public.assert_scan_worker()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  -- logged-out calls are controlled by grants (removed in step 4)
  if auth.role() = 'authenticated' and not exists (
    select 1 from auth.users u
    where u.id = auth.uid() and u.email = 'cardvault-worker@example.invalid'
  ) then
    raise exception 'not the scan worker' using errcode = '42501';
  end if;
end $function$

revoke execute on function public.assert_scan_worker() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.claim_next_scan()
 RETURNS TABLE(session_id uuid, user_id uuid, photo_url text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_scan_worker();
  return query
  with next_row as (
    select s0.id from public.scan_sessions s0
    where s0.status = 'pending'
    order by s0.created_at asc, s0.id asc
    limit 1 for update skip locked
  )
  update public.scan_sessions s set status = 'processing'
  from next_row where s.id = next_row.id
  returning s.id, s.user_id, s.photo_url;
end $function$

CREATE OR REPLACE FUNCTION public.complete_scan(p_session_id uuid, p_card_id uuid, p_confidence numeric, p_candidates jsonb, p_status text DEFAULT 'done'::text, p_ocr_text text DEFAULT NULL::text, p_ocr_verified boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_scan_worker();
  update public.scan_sessions
  set identified_card_id = p_card_id, confidence = p_confidence, candidates = p_candidates,
      status = p_status, ocr_text = p_ocr_text, ocr_verified = p_ocr_verified
  where id = p_session_id and status = 'processing';
  return found;
end $function$

CREATE OR REPLACE FUNCTION public.fail_scan(p_session_id uuid, p_error text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_scan_worker();
  update public.scan_sessions
  set status = 'failed',
      candidates = case when p_error is null then candidates
                        else jsonb_build_object('error', p_error) end
  where id = p_session_id and status in ('pending', 'processing');
  return found;
end $function$

CREATE OR REPLACE FUNCTION public.requeue_stale_scans()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare n integer;
begin
  perform public.assert_scan_worker();
  update public.scan_sessions set status = 'pending' where status = 'processing';
  get diagnostics n = row_count;
  return n;
end $function$

grant execute on function
  public.claim_next_scan(),
  public.complete_scan(uuid,uuid,numeric,jsonb,text,text,boolean),
  public.fail_scan(uuid,text),
  public.requeue_stale_scans()
to authenticated;

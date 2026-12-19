-- 0020_lock_down_worker_rpc_execute.sql
-- IridesMint security hardening, Dec 19 2026.
--
-- Worker-only SECURITY DEFINER RPCs must not be callable through the public
-- Data API by anon/authenticated roles. assert_scan_worker() remains defense
-- in depth, but the ACL is the primary boundary. The trusted scan worker uses
-- the service_role key and retains EXECUTE.
--
-- Applied directly to the live project during the Dec 19 remediation pass;
-- this file records the exact, repeatable source change for migration-ledger
-- reconciliation. Do not re-run blindly until the migration history is
-- reconciled and the live grants have been checked.

begin;

revoke execute on function public.claim_next_scan() from public, anon, authenticated;
revoke execute on function public.complete_scan(uuid, uuid, numeric, jsonb, text, text, boolean) from public, anon, authenticated;
revoke execute on function public.fail_scan(uuid, text) from public, anon, authenticated;
revoke execute on function public.requeue_stale_scans() from public, anon, authenticated;
revoke execute on function public.expired_scan_photos(integer) from public, anon, authenticated;
revoke execute on function public.get_scan_scope(uuid) from public, anon, authenticated;
revoke execute on function public.record_scan_photo_purge(text[]) from public, anon, authenticated;

grant execute on function public.claim_next_scan() to service_role;
grant execute on function public.complete_scan(uuid, uuid, numeric, jsonb, text, text, boolean) to service_role;
grant execute on function public.fail_scan(uuid, text) to service_role;
grant execute on function public.requeue_stale_scans() to service_role;
grant execute on function public.expired_scan_photos(integer) to service_role;
grant execute on function public.get_scan_scope(uuid) to service_role;
grant execute on function public.record_scan_photo_purge(text[]) to service_role;

commit;

-- CardVault — Dec 4, 2026: ROLLBACK for step 4 of the scan-worker lockdown.
-- WARNING: this REOPENS the security hole (anon can again claim/fake/fail scans).
-- Use ONLY as a temporary break-glass if scanning breaks after step 4, and only
-- together with restoring the OLD scan_worker.py (backup:
-- worker/scan_worker.py.bak-20261204). Re-apply step 4 as soon as scanning works.
-- Reconstructed from the live grants; the original rollback_step4.sql lived in
-- /tmp/worker-fix, wiped by a VM replacement.

grant execute on function
  public.claim_next_scan(),
  public.complete_scan(uuid,uuid,numeric,jsonb,text,text,boolean),
  public.fail_scan(uuid,text),
  public.requeue_stale_scans()
to anon;

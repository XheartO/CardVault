-- CardVault — Dec 4, 2026: scan-worker lockdown, STEP 4.
-- RECONSTRUCTED Dec 4, 2026 from the live database grants (original
-- step4_close_public_access.sql lived in /tmp/worker-fix, wiped by a VM replacement).
-- Apply ONLY after the NEW worker (signed in as the dedicated worker user) has
-- completed a real scan. After this, only authenticated callers may invoke the
-- four queue RPCs, and assert_scan_worker() restricts authenticated callers to
-- the worker user alone. NEVER re-grant these functions to anon — that reopens
-- the hole the lockdown closed.

revoke execute on function
  public.claim_next_scan(),
  public.complete_scan(uuid,uuid,numeric,jsonb,text,text,boolean),
  public.fail_scan(uuid,text),
  public.requeue_stale_scans()
from public, anon;

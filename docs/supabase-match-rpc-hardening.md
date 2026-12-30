# Supabase match RPC hardening plan

**Status:** Prepared only. No live database privileges have been changed.

## Finding

The 2026-12-29 Supabase advisor scan reported two public SECURITY DEFINER functions executable by anon:

- public.match_cards(extensions.vector, uuid[])
- public.match_cards_scoped(extensions.vector, uuid[])

Repository review found the browser app does not call these RPCs directly. The dedicated scan worker calls match_cards using the public anon key today, while the scan-card Edge Function calls match_cards with its admin client.

The matching functions return catalog match candidates, not user-owned collection data. The immediate concern is an unauthenticated caller being able to trigger expensive vector matching work.

## Code change in this branch

The worker RPC allowlist now includes match_cards. That makes the worker call it with its dedicated worker-user JWT instead of the anon key. Its authenticated grant already exists.

## Required rollout order

1. Review and deploy the worker code to the scan-worker VM.
2. Restart the worker and confirm a real beta scan completes successfully.
3. Only then apply the SQL below through the project's normal migration workflow.
4. Verify the anon grants are gone and the worker scan still succeeds.
5. Re-run Supabase advisors.

Do not apply the SQL before the worker update is deployed. Doing so would break the current worker because it currently calls match_cards with the anon key.

## Proposed SQL for a reviewed migration

```sql
-- Remove anonymous execution while retaining the existing authenticated
-- grant required by the dedicated worker user.
revoke execute on function public.match_cards(extensions.vector, uuid[]) from anon, public;
revoke execute on function public.match_cards_scoped(extensions.vector, uuid[]) from anon, public;

-- These immutable helper functions use built-ins and schema-qualified
-- cross-function calls. An empty search_path removes the mutable-path lint.
alter function public.risk_normalize_email(text) set search_path = '';
alter function public.risk_shadow_score(text[], boolean) set search_path = '';
alter function public.risk_signal_weight(text) set search_path = '';
```

## Verification SQL

```sql
select
  p.proname,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('match_cards', 'match_cards_scoped')
order by p.proname;

select p.proname, p.proconfig
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('risk_normalize_email', 'risk_shadow_score', 'risk_signal_weight')
order by p.proname;
```

Expected after rollout:
- anon_can_execute = false for both matching functions.
- authenticated_can_execute = true for both, because the worker authenticates as a dedicated user.
- Each risk helper has search_path="".

## Remaining risk / follow-up

This is not a complete lockdown of the matching RPCs. The authenticated role remains able to execute them, so a normal signed-in user may still invoke them directly. The worker uses the authenticated role too. A stronger worker-only boundary requires a separate caller-identity check or a dedicated database role, with explicit testing of both the worker and Edge Function paths before rollout.

The broader 70-function authenticated SECURITY DEFINER advisor finding must be reviewed function-by-function. Do not blanket-revoke authenticated execution: many current app workflows intentionally use guarded RPCs for collection, progression, marketplace and profile operations.

The anonymous-policy advisor findings are largely explained by deliberate public catalog and price reads plus the anonymous-key API model. Review individual policies rather than removing public read access wholesale.

## Release boundary

This branch contains the worker credential-path change and this rollout plan only. No database migration was applied, no worker VM was changed, and no production deployment was made.

-- 0049: verify and document the out-of-band 0046 rights schema state.
-- Migration 0046 was applied in controlled SQL batches before it was
-- entered in the migration ledger. This migration deliberately does not
-- replay 0046 or fabricate its historical version; it asserts that the
-- expected schema objects exist and records this reconciliation point.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema='public' and table_name='card_images'
       and column_name='rights_tier'
  ) or not exists (
    select 1 from information_schema.columns
     where table_schema='public' and table_name='card_images'
       and column_name='rights_reviewed_at'
  ) or to_regclass('public.rights_monetization_policy') is null
    or to_regclass('public.rights_kill_switches') is null
    or to_regprocedure('public.rights_display_allowed(text,text,text,text,text)') is null
    or to_regprocedure('public.rights_backfill_batch(integer)') is null
  then
    raise exception '0046 rights schema is incomplete; refusing migration-history reconciliation';
  end if;
end
$$;

comment on function public.rights_backfill_batch(integer) is
  'Rights backfill batch; schema introduced by 0046 (applied in controlled batches), repaired by 0047. See migration ledger reconciliation 0049.';

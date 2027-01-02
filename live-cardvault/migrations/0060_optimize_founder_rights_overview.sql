-- 0060: make the Founder rights overview use persisted classification fields.
-- This avoids re-running rights_classify over the entire 281k+ image catalog
-- on every dashboard load, and distinguishes automated classification from
-- actual human rights review. Existing JSON keys remain for client compatibility.

create or replace function public.founder_rights_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  v_actor public.profiles%rowtype := public.founder_admin_actor();
  v_result jsonb;
begin
  with base as materialized (
    select ci.rights_tier tier,
           ci.display_scope scope,
           coalesce(nullif(ci.source_name, ''), 'unclassified') source_name,
           ci.rights_reviewed_at,
           ci.rights_reviewed_by,
           c.category
      from public.card_images ci
      join public.cards c on c.id = ci.card_id
  ),
  stats as (
    select count(*) total,
           count(*) filter (where rights_reviewed_at is not null) classified,
           count(*) filter (where rights_reviewed_by in
             ('0046-backfill-dec29','0047-backfill-dec29')) auto_classified,
           count(*) filter (where rights_reviewed_at is not null
             and coalesce(rights_reviewed_by,'') not in
               ('0046-backfill-dec29','0047-backfill-dec29')) human_reviewed
      from base
  ),
  tiers as (
    select tier, count(*) n from base group by tier
  ),
  scopes as (
    select scope, count(*) n from base group by scope
  ),
  by_category as (
    select category, count(*) total,
           count(*) filter (where tier='T1') t1,
           count(*) filter (where tier='T3') t3,
           count(*) filter (where tier='T4') t4
      from base group by category
  ),
  by_source as (
    select source_name, count(*) n from base group by source_name
  )
  select jsonb_build_object(
    'tiers', coalesce((select jsonb_object_agg(tier,n) from tiers), '{}'::jsonb),
    'scopes', coalesce((select jsonb_object_agg(scope,n) from scopes), '{}'::jsonb),
    'backfill_reviewed', (select classified from stats),
    'backfill_total', (select total from stats),
    'backfill_auto_classified', (select auto_classified from stats),
    'human_reviewed', (select human_reviewed from stats),
    'by_category', coalesce((select jsonb_agg(row_to_json(x) order by x.category)
                               from by_category x), '[]'::jsonb),
    'by_source', coalesce((select jsonb_agg(row_to_json(y) order by y.n desc)
                             from by_source y), '[]'::jsonb),
    'kill_switches', coalesce((select jsonb_agg(row_to_json(k) order by k.scope_type,k.scope_value)
                                 from public.rights_kill_switches k), '[]'::jsonb),
    'policy', (select row_to_json(p) from public.rights_monetization_policy p where p.id=1)
  ) into v_result;
  return v_result;
end
$function$;

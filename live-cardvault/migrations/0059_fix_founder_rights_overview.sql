-- 0059: fix founder rights dashboard aggregation.
-- rights_classify is set-returning; invoke it in FROM/LATERAL rather than
-- inside COALESCE, which raises 0A000 when the founder dashboard is opened.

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
  select jsonb_build_object(
    'tiers', coalesce((select jsonb_object_agg(tier, n) from (
      select coalesce(case when ci.rights_reviewed_at is not null
                           then ci.rights_tier end, rc.rights_tier) tier,
             count(*) n
        from public.card_images ci
        join public.cards c on c.id = ci.card_id
        cross join lateral public.rights_classify(
          c.category, ci.side, ci.source, ci.storage_path) rc
       group by 1) t), '{}'::jsonb),
    'scopes', coalesce((select jsonb_object_agg(scope, n) from (
      select coalesce(case when ci.rights_reviewed_at is not null
                           then ci.display_scope end, rc.display_scope) scope,
             count(*) n
        from public.card_images ci
        join public.cards c on c.id = ci.card_id
        cross join lateral public.rights_classify(
          c.category, ci.side, ci.source, ci.storage_path) rc
       group by 1) s), '{}'::jsonb),
    'backfill_reviewed', (select count(*) from public.card_images
       where rights_reviewed_at is not null),
    'backfill_total', (select count(*) from public.card_images),
    'by_category', coalesce((select jsonb_agg(row_to_json(x) order by x.category) from (
      select c.category,
             count(*) total,
             count(*) filter (where eff.tier = 'T1') t1,
             count(*) filter (where eff.tier = 'T3') t3,
             count(*) filter (where eff.tier = 'T4') t4
        from public.card_images ci
        join public.cards c on c.id = ci.card_id
        cross join lateral public.rights_classify(
          c.category, ci.side, ci.source, ci.storage_path) rc
        cross join lateral (select coalesce(
          case when ci.rights_reviewed_at is not null then ci.rights_tier end,
          rc.rights_tier) tier) eff
       group by c.category) x), '[]'::jsonb),
    'by_source', coalesce((select jsonb_agg(row_to_json(y) order by y.n desc) from (
      select coalesce(case when ci.rights_reviewed_at is not null
                           then ci.source_name end, rc.source_name,
                      'unknown') source_name, count(*) n
        from public.card_images ci
        join public.cards c on c.id = ci.card_id
        cross join lateral public.rights_classify(
          c.category, ci.side, ci.source, ci.storage_path) rc
       group by 1) y), '[]'::jsonb),
    'kill_switches', coalesce((select jsonb_agg(row_to_json(k) order by k.scope_type, k.scope_value)
      from public.rights_kill_switches k), '[]'::jsonb),
    'policy', (select row_to_json(p) from public.rights_monetization_policy p where p.id = 1)
  ) into v_result;
  return v_result;
end
$function$;

-- Rollback 0049. XP ledger rows and unlocked badges are kept (earned rewards
-- are never clawed back); mission tables/functions are removed.
drop function if exists public.sync_beta_explorer_mission();
drop function if exists public.start_beta_explorer_mission();
drop function if exists public.get_beta_explorer_mission();
drop function if exists public._beta_explorer_sync(uuid);
drop function if exists public._beta_explorer_summary(uuid);
delete from public.progression_achievements where code = 'beta_explorer'
  and not exists (select 1 from public.user_achievements where code = 'beta_explorer');
drop table if exists public.beta_explorer_cards;
drop table if exists public.beta_explorer_missions;
-- Restore pre-0049 stats (no beta_explorer key) so progress_sync keeps working.
create or replace function public._progress_stats(p_uid uuid, p_today date)
returns jsonb language sql stable set search_path = public, pg_temp as $$
  with L as (select coalesce(public._progress_launch(), 'infinity'::timestamptz) as t)
  select jsonb_build_object(
    'cards_collected',  (select count(*) from (
                           select ci.card_id from public.collection_items ci
                           join public.cards c on c.id = ci.card_id and c.set_id is not null and c.card_number is not null
                           where ci.user_id = p_uid group by ci.card_id
                           having min(ci.created_at) >= (select t from L)) x),
    'cards_identified', (select count(distinct s.identified_card_id) from public.scan_sessions s
                           join public.cards c on c.id = s.identified_card_id and c.set_id is not null and c.card_number is not null
                           where s.user_id = p_uid and s.status = 'done' and s.identified_card_id is not null
                             and (s.ocr_verified or coalesce(s.candidates->>'auto_accept','') = 'true')
                             and coalesce(s.completed_at, s.created_at) >= (select t from L)),
    'check_in_days',    (select count(*) from public.progression_days where user_id = p_uid),
    'streak_days',      (select longest_streak from public._progress_streak(p_uid, p_today)),
    'total_xp',         (select coalesce(sum(xp), 0) from public.progression_events where user_id = p_uid)
  )
$$;

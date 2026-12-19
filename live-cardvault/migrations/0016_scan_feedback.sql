-- 0016_scan_feedback.sql — IridesMint scan-feedback logging (Lane D, Dec 16, 2026)
-- Spec: ~/workspace/proactivity/scan-learning-dec15/iridesmint-scan-learning-spec.md
-- Approved by Travis (scan-feedback logging). NOT applied by this lane —
-- coordinator decides/applies.
--
-- Additive only. Creates one append-only table + one RPC. Touches nothing
-- else. In particular it does NOT touch the worker RPCs
-- (claim_next_scan / complete_scan / fail_scan / requeue_stale_scans) or
-- their grants — never re-grant those to anon.
--
-- Verified names (code/docs, Dec 16):
--   public.scan_sessions(id uuid, user_id uuid, ...)  — phase0_db_foundations.sql,
--     src/supabase.js createScanSession/getScanSession
--   public.cards(id uuid, ...)                        — match_cards returns card_id uuid
--   public.card_variants(id, card_id, is_default, image_distinct, source_key, ...)
--     — ingest-dec15 plugin.py inserts (card_id, variant_name, ...); 0014 added
--     is_default/image_distinct/source_key
-- Assumptions (verify in pre-apply checks below): card_variants.id is uuid;
--   gen_random_uuid() available (pgcrypto / PG13+ core — standard on Supabase).
--
-- Lockdown pattern mirrors 2026-12-11-progression.sql: RLS on, revoke all
-- from public/anon/authenticated, grant select to authenticated with an
-- own-rows policy, writes ONLY through a SECURITY DEFINER RPC granted to
-- authenticated. No direct insert/update/delete for anon or authenticated.
--
-- Idempotent-ish: safe to re-run. Table/indexes use IF NOT EXISTS, the
-- function is CREATE OR REPLACE, the policy is guarded, grants/revokes are
-- naturally idempotent. Note: re-running does NOT alter an existing table's
-- columns/constraints — if the shape ever changes, write 0017.

-- ---------------------------------------------------------------- table ---
create table if not exists public.scan_feedback (
  id                uuid primary key default gen_random_uuid(),
  scan_session_id   uuid not null references public.scan_sessions(id) on delete cascade,
  user_id           uuid not null references auth.users(id) on delete cascade,
  created_at        timestamptz not null default now(),
  action            text not null check (action in (
                      'confirmed_top1',     -- user accepted the top-1 answer
                      'picked_candidate',   -- user picked from the shown candidates
                      'corrected_search',   -- user found it via manual/set search after a miss
                      'rejected_none',      -- "none of these"
                      'saved_to_collection' -- saved the (confirmed/picked) card
                    )),
  chosen_card_id    uuid references public.cards(id) on delete set null,
  chosen_variant_id uuid references public.card_variants(id) on delete set null,
  picked_rank       smallint check (picked_rank is null or picked_rank between 1 and 3),
  slabbed           boolean,              -- null = UI didn't know
  platform          text check (platform is null or char_length(platform) <= 64),
  -- Shape rules, enforced again in the RPC (defense in depth):
  constraint scan_feedback_rank_only_when_picked check (
    (action = 'picked_candidate' and picked_rank is not null)
    or (action <> 'picked_candidate' and picked_rank is null)
  ),
  constraint scan_feedback_card_required_except_rejected check (
    action = 'rejected_none' or chosen_card_id is not null
  ),
  constraint scan_feedback_no_card_when_rejected check (
    action <> 'rejected_none' or chosen_card_id is null
  ),
  constraint scan_feedback_variant_needs_card check (
    chosen_variant_id is null or chosen_card_id is not null
  )
);

comment on table public.scan_feedback is
  'Append-only scan outcome log (0016). One row per user action on a scan result. Writes only via record_scan_feedback().';

create index if not exists scan_feedback_session_idx
  on public.scan_feedback (scan_session_id);
create index if not exists scan_feedback_user_created_idx
  on public.scan_feedback (user_id, created_at desc);
create index if not exists scan_feedback_action_created_idx
  on public.scan_feedback (action, created_at desc);
create index if not exists scan_feedback_chosen_card_idx
  on public.scan_feedback (chosen_card_id) where chosen_card_id is not null;

-- ------------------------------------------------------------------ RLS ---
alter table public.scan_feedback enable row level security;

-- Supabase default privileges grant broadly on new public tables; take it
-- all back, then give back select-only. Deliberately NO insert/update/delete
-- grants and NO write policies: append-only, RPC is the only write path.
revoke all on public.scan_feedback from public, anon, authenticated;
grant select on public.scan_feedback to authenticated;

do $$ begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'scan_feedback'
      and policyname = 'scan_feedback_select_own'
  ) then
    create policy scan_feedback_select_own on public.scan_feedback
      for select to authenticated
      using ((select auth.uid()) = user_id);
  end if;
end $$;

-- ------------------------------------------------------------------ RPC ---
-- The only write path. Validates: signed in, action shape, caller owns the
-- scan session, chosen card exists, chosen variant exists AND belongs to
-- the chosen card. Returns the new feedback row id.
create or replace function public.record_scan_feedback(
  p_scan_session_id   uuid,
  p_action            text,
  p_chosen_card_id    uuid    default null,
  p_chosen_variant_id uuid    default null,
  p_picked_rank       integer default null,
  p_slabbed           boolean default null,
  p_platform          text    default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;

  if p_action is null or p_action not in (
       'confirmed_top1', 'picked_candidate', 'corrected_search',
       'rejected_none', 'saved_to_collection') then
    raise exception 'invalid action: %', coalesce(p_action, '<null>')
      using errcode = '22023';
  end if;

  -- Caller must own the session. (Also proves the session exists; a session
  -- belonging to someone else is indistinguishable from a missing one.)
  if p_scan_session_id is null or not exists (
       select 1 from public.scan_sessions s
       where s.id = p_scan_session_id and s.user_id = v_uid) then
    raise exception 'scan session not found' using errcode = 'P0002';
  end if;

  if p_action = 'rejected_none' then
    if p_chosen_card_id is not null or p_chosen_variant_id is not null
       or p_picked_rank is not null then
      raise exception 'rejected_none takes no card, variant, or rank'
        using errcode = '22023';
    end if;
  else
    if p_chosen_card_id is null then
      raise exception 'chosen card required for %', p_action
        using errcode = '22023';
    end if;
    if not exists (select 1 from public.cards c where c.id = p_chosen_card_id) then
      raise exception 'chosen card not found' using errcode = 'P0002';
    end if;
    if p_chosen_variant_id is not null and not exists (
         select 1 from public.card_variants v
         where v.id = p_chosen_variant_id and v.card_id = p_chosen_card_id) then
      raise exception 'chosen variant not found for chosen card'
        using errcode = 'P0002';
    end if;
  end if;

  if p_action = 'picked_candidate' then
    if p_picked_rank is null or p_picked_rank not between 1 and 3 then
      raise exception 'picked_candidate requires rank 1-3'
        using errcode = '22023';
    end if;
  elsif p_picked_rank is not null then
    raise exception 'rank only applies to picked_candidate'
      using errcode = '22023';
  end if;

  insert into public.scan_feedback (
    scan_session_id, user_id, action, chosen_card_id, chosen_variant_id,
    picked_rank, slabbed, platform)
  values (
    p_scan_session_id, v_uid, p_action, p_chosen_card_id, p_chosen_variant_id,
    p_picked_rank::smallint, p_slabbed,
    nullif(left(coalesce(p_platform, ''), 64), ''))
  returning id into v_id;

  return v_id;
end $$;

comment on function public.record_scan_feedback(uuid, text, uuid, uuid, integer, boolean, text) is
  'Append one scan_feedback row for a session the caller owns (0016). Authenticated only.';

revoke all on function public.record_scan_feedback(uuid, text, uuid, uuid, integer, boolean, text)
  from public, anon;
grant execute on function public.record_scan_feedback(uuid, text, uuid, uuid, integer, boolean, text)
  to authenticated;

-- --------------------------------------------------------------- VERIFY ---
-- Run AFTER applying (read-only; via query.py one SELECT at a time):
--  a) table + RLS:      select relrowsecurity from pg_class
--                         where oid = 'public.scan_feedback'::regclass;  -- t
--  b) columns/FKs:      select column_name, data_type from information_schema.columns
--                         where table_schema='public' and table_name='scan_feedback'
--                         order by ordinal_position;
--  c) no direct writes: select has_table_privilege('authenticated','public.scan_feedback','insert'),
--                              has_table_privilege('authenticated','public.scan_feedback','update'),
--                              has_table_privilege('authenticated','public.scan_feedback','delete'),
--                              has_table_privilege('anon','public.scan_feedback','select');
--                         -- all false
--  d) select-own only:  select policyname, cmd, roles from pg_policies
--                         where schemaname='public' and tablename='scan_feedback';
--                         -- exactly one row: scan_feedback_select_own / SELECT / {authenticated}
--  e) RPC grants:       select has_function_privilege('authenticated',
--                           'public.record_scan_feedback(uuid,text,uuid,uuid,integer,boolean,text)','execute'),
--                              has_function_privilege('anon',
--                           'public.record_scan_feedback(uuid,text,uuid,uuid,integer,boolean,text)','execute');
--                         -- true, false
--  f) worker RPCs unchanged (anon must NOT have execute on any of these):
--                       select p.proname,
--                              has_function_privilege('anon', p.oid, 'execute') as anon_exec
--                         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--                         where n.nspname='public' and p.proname in
--                           ('claim_next_scan','complete_scan','fail_scan','requeue_stale_scans');
--                         -- capture BEFORE applying too, and diff.
--  g) smoke (signed-in test user, PostgREST): POST /rest/v1/rpc/record_scan_feedback
--     with own session id -> returns uuid; same call with someone else's
--     session id -> error; direct POST /rest/v1/scan_feedback -> 403/42501.
-- Rollback (additive, nothing depends on it yet):
--   drop function if exists public.record_scan_feedback(uuid,text,uuid,uuid,integer,boolean,text);
--   drop table if exists public.scan_feedback;

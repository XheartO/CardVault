-- TEST ONLY. A minimal stand-in for the parts of the live Supabase project the
-- progression migration touches. Policies and grants copy what the live
-- database has (read Dec 11, 2026 via pg_policies / role_table_grants).
create schema if not exists auth;
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, is_anonymous boolean not null default false);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant usage on schema public to anon, authenticated;

create table public.cards (id uuid primary key default gen_random_uuid(), name text not null, set_id uuid, card_number text, subject_name text);
create table public.collection_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  card_id uuid not null references public.cards(id),
  variant_id uuid, quantity int not null default 1 check (quantity > 0),
  created_at timestamptz not null default now());
create table public.scan_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  status text not null default 'pending', identified_card_id uuid references public.cards(id),
  confidence numeric, candidates jsonb, ocr_verified boolean not null default false,
  created_at timestamptz not null default now(), completed_at timestamptz);

alter table public.collection_items enable row level security;
alter table public.scan_sessions enable row level security;
create policy ci_sel on public.collection_items for select to authenticated using ((select auth.uid()) = user_id);
create policy ci_ins on public.collection_items for insert to authenticated with check ((select auth.uid()) = user_id);
create policy ci_upd on public.collection_items for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy ci_del on public.collection_items for delete to authenticated using ((select auth.uid()) = user_id);
create policy ss_sel on public.scan_sessions for select to authenticated using ((select auth.uid()) = user_id);
create policy ss_del on public.scan_sessions for delete to authenticated using ((select auth.uid()) = user_id);
create policy ss_ins on public.scan_sessions for insert to authenticated with check ((select auth.uid()) = user_id and status = 'pending' and identified_card_id is null and confidence is null and candidates is null and ocr_verified is not true);
-- live grants: authenticated has NO update on scan_sessions
grant select, insert, update, delete on public.collection_items to authenticated;
grant select, insert, delete on public.scan_sessions to authenticated;
grant select on public.cards to authenticated;
-- test clock, swapped in for _progress_now() AFTER the migration runs
create table public.test_clock (t timestamptz);

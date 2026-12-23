-- 0033_subscription_waitlist.sql — server-authoritative paid-plan waitlist
-- (Dec 23, 2026, ChatGPT handoff integration). Replaces browser-local
-- storage: joining is recorded against the signed-in beta member so launch
-- notification is real. No payment, entitlement, or charge is created.
-- RPC-only: RLS on, no policies, no anon access.

create table if not exists public.subscription_waitlist (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  plan text not null check (plan in ('pro', 'dealer')),
  billing_cycle text not null default 'monthly'
    check (billing_cycle in ('monthly', 'yearly')),
  joined_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.subscription_waitlist enable row level security;
revoke all on table public.subscription_waitlist from public, anon, authenticated;

create or replace function public.join_subscription_waitlist(
  p_plan text,
  p_billing_cycle text default 'monthly'
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.subscription_waitlist%rowtype;
begin
  if v_uid is null then
    raise exception 'sign_in_required' using errcode = '28000';
  end if;
  if p_plan not in ('pro', 'dealer') then
    raise exception 'unknown plan';
  end if;
  if coalesce(p_billing_cycle, 'monthly') not in ('monthly', 'yearly') then
    raise exception 'unknown billing cycle';
  end if;
  if not exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'member_required' using errcode = '42501';
  end if;
  insert into public.subscription_waitlist (user_id, plan, billing_cycle)
  values (v_uid, p_plan, coalesce(p_billing_cycle, 'monthly'))
  on conflict (user_id) do update
    set plan = excluded.plan,
        billing_cycle = excluded.billing_cycle,
        updated_at = now()
  returning * into v_row;
  return jsonb_build_object(
    'plan', v_row.plan,
    'billing_cycle', v_row.billing_cycle,
    'joined_at', v_row.joined_at);
end $$;

create or replace function public.get_my_subscription_waitlist()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.subscription_waitlist%rowtype;
begin
  if auth.uid() is null then
    raise exception 'sign_in_required' using errcode = '28000';
  end if;
  select * into v_row from public.subscription_waitlist where user_id = auth.uid();
  if not found then return null; end if;
  return jsonb_build_object(
    'plan', v_row.plan,
    'billing_cycle', v_row.billing_cycle,
    'joined_at', v_row.joined_at);
end $$;

revoke all on function public.join_subscription_waitlist(text, text) from public, anon;
grant execute on function public.join_subscription_waitlist(text, text) to authenticated;
revoke all on function public.get_my_subscription_waitlist() from public, anon;
grant execute on function public.get_my_subscription_waitlist() to authenticated;

comment on table public.subscription_waitlist is
  'Paid-plan launch waitlist (0033). Interest only — no payment or entitlement.';

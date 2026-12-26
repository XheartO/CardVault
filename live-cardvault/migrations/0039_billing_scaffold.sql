-- 0039_billing_scaffold.sql — Subscription billing scaffold (Dec 25, 2026)
--
-- Setup-ready, DISABLED by default. No Stripe account is connected, no
-- checkout exists, and nothing can charge. billing_config.enabled=false
-- and the edge functions fail closed until Travis: (1) approves pricing,
-- (2) connects Stripe (test mode first) via secure flow, (3) clears
-- licensing/counsel/tax/app-store gates in docs/SUBSCRIPTIONS.md.
--
-- Model: Stripe is source of truth for paid state; verified webhooks sync
-- billing_subscriptions + premium_entitlements(source='paid'). Founder
-- comps (0038) are untouched and always win. Clients can only read their
-- own billing summary via get_my_billing(); all writes are service-role
-- RPC (billing_apply_subscription) called by the webhook edge function.

create table if not exists public.billing_config (
  id integer primary key check (id = 1),
  enabled boolean not null default false,
  provider text not null default 'stripe' check (provider in ('stripe')),
  mode text not null default 'disabled'
    check (mode in ('disabled', 'test', 'live')),
  -- Draft price catalog (cents). Travis approval pending; Stripe Price IDs
  -- are created in Stripe and referenced from edge-function secrets, never
  -- hardcoded here.
  draft_prices jsonb not null default jsonb_build_object(
    'pro_monthly_cents', 799, 'pro_yearly_cents', 7999,
    'dealer_monthly_cents', 1999, 'dealer_yearly_cents', 19999,
    'currency', 'usd'),
  updated_at timestamptz not null default now(),
  check (enabled = false or mode in ('test', 'live'))
);
insert into public.billing_config (id) values (1) on conflict (id) do nothing;
alter table public.billing_config enable row level security;
revoke all on table public.billing_config from public, anon, authenticated;

create table if not exists public.billing_customers (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  provider text not null default 'stripe',
  provider_customer_id text not null unique,
  livemode boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.billing_customers enable row level security;
revoke all on table public.billing_customers from public, anon, authenticated;

create table if not exists public.billing_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  provider text not null default 'stripe',
  provider_subscription_id text not null unique,
  provider_customer_id text,
  tier text not null check (tier in ('pro', 'dealer')),
  billing_cycle text check (billing_cycle in ('monthly', 'yearly')),
  status text not null check (status in
    ('incomplete','incomplete_expired','trialing','active','past_due',
     'canceled','unpaid','paused')),
  price_id text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  canceled_at timestamptz,
  livemode boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists billing_subscriptions_user_idx
  on public.billing_subscriptions (user_id, status);
alter table public.billing_subscriptions enable row level security;
revoke all on table public.billing_subscriptions from public, anon, authenticated;

-- Webhook idempotency ledger: one row per provider event id.
create table if not exists public.billing_events (
  provider_event_id text primary key,
  event_type text not null,
  livemode boolean not null default false,
  processed_at timestamptz not null default now()
);
alter table public.billing_events enable row level security;
revoke all on table public.billing_events from public, anon, authenticated;

comment on table public.billing_config is
  'Billing kill-switch (0039). enabled=false until pricing/Stripe/counsel gates clear.';
comment on table public.billing_subscriptions is
  'Provider subscription mirror synced only by verified webhooks (0039). RPC-only.';
comment on table public.billing_events is
  'Webhook idempotency ledger (0039). RPC-only.';

-- Member read: own entitlement + subscription summary + kill-switch state.
create or replace function public.get_my_billing()
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_uid uuid := auth.uid(); v_cfg public.billing_config%rowtype;
begin
  if v_uid is null then
    raise exception 'sign_in_required' using errcode = '42501';
  end if;
  select * into v_cfg from public.billing_config where id = 1;
  return jsonb_build_object(
    'billing_enabled', coalesce(v_cfg.enabled, false),
    'billing_mode', coalesce(v_cfg.mode, 'disabled'),
    'entitlement', public.effective_premium_entitlement(v_uid),
    'subscription', (
      select jsonb_build_object(
        'tier', s.tier, 'status', s.status,
        'billing_cycle', s.billing_cycle,
        'current_period_end', s.current_period_end,
        'cancel_at_period_end', s.cancel_at_period_end,
        'livemode', s.livemode)
      from public.billing_subscriptions s
      where s.user_id = v_uid
      order by s.updated_at desc limit 1));
end $$;

-- Service-role only: webhook sync. Idempotent on event id; grants/expires
-- the paid entitlement to mirror provider status. Never touches comps.
create or replace function public.billing_apply_subscription(
  p_event_id text, p_event_type text, p_livemode boolean,
  p_user_id uuid, p_customer_id text, p_subscription_id text,
  p_tier text, p_cycle text, p_status text, p_price_id text,
  p_period_start timestamptz, p_period_end timestamptz,
  p_cancel_at_period_end boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare v_inserted boolean; v_active boolean;
begin
  if p_tier not in ('pro', 'dealer') then
    raise exception 'tier must be pro or dealer' using errcode = '22023';
  end if;
  insert into public.billing_events (provider_event_id, event_type, livemode)
  values (p_event_id, p_event_type, coalesce(p_livemode, false))
  on conflict (provider_event_id) do nothing
  returning true into v_inserted;
  if not coalesce(v_inserted, false) then
    return jsonb_build_object('duplicate', true);
  end if;

  if p_customer_id is not null then
    insert into public.billing_customers (user_id, provider_customer_id, livemode)
    values (p_user_id, p_customer_id, coalesce(p_livemode, false))
    on conflict (user_id) do update
      set provider_customer_id = excluded.provider_customer_id,
          livemode = excluded.livemode, updated_at = now();
  end if;

  insert into public.billing_subscriptions
    (user_id, provider_subscription_id, provider_customer_id, tier,
     billing_cycle, status, price_id, current_period_start,
     current_period_end, cancel_at_period_end, livemode,
     canceled_at)
  values (p_user_id, p_subscription_id, p_customer_id, p_tier, p_cycle,
     p_status, p_price_id, p_period_start, p_period_end,
     coalesce(p_cancel_at_period_end, false), coalesce(p_livemode, false),
     case when p_status = 'canceled' then now() end)
  on conflict (provider_subscription_id) do update
    set tier = excluded.tier, billing_cycle = excluded.billing_cycle,
        status = excluded.status, price_id = excluded.price_id,
        current_period_start = excluded.current_period_start,
        current_period_end = excluded.current_period_end,
        cancel_at_period_end = excluded.cancel_at_period_end,
        livemode = excluded.livemode,
        canceled_at = case when excluded.status = 'canceled'
                           then coalesce(public.billing_subscriptions.canceled_at, now())
                           else public.billing_subscriptions.canceled_at end,
        updated_at = now();

  -- Paid access while trialing/active; past_due keeps access through the
  -- paid period (dunning grace) but does not extend beyond it.
  v_active := p_status in ('trialing', 'active', 'past_due')
    and (p_period_end is null or p_period_end > now());
  if v_active then
    update public.premium_entitlements
       set status = 'revoked', revoked_at = now(),
           revoke_reason = 'superseded by billing sync', updated_at = now()
     where user_id = p_user_id and source = 'paid' and status = 'active'
       and tier <> p_tier;
    insert into public.premium_entitlements
      (user_id, tier, source, status, starts_at, expires_at, grant_reason)
    values (p_user_id, p_tier, 'paid', 'active',
            coalesce(p_period_start, now()), p_period_end,
            'stripe webhook ' || p_event_type)
    on conflict (user_id) where source = 'paid' and status = 'active'
    do update set tier = excluded.tier, expires_at = excluded.expires_at,
                  updated_at = now();
  else
    update public.premium_entitlements
       set status = 'expired', updated_at = now()
     where user_id = p_user_id and source = 'paid' and status = 'active';
  end if;
  return jsonb_build_object('duplicate', false, 'access_active', v_active);
end $$;

revoke all on function public.get_my_billing() from public, anon;
grant execute on function public.get_my_billing() to authenticated;
revoke all on function public.billing_apply_subscription(
  text, text, boolean, uuid, text, text, text, text, text, text,
  timestamptz, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.billing_apply_subscription(
  text, text, boolean, uuid, text, text, text, text, text, text,
  timestamptz, timestamptz, boolean) to service_role;

-- Fail closed: billing must still be disabled after this migration.
do $$
begin
  if exists (select 1 from public.billing_config where id = 1 and enabled) then
    raise exception 'billing scaffold must ship disabled';
  end if;
end $$;

-- Rollback for 0039_billing_scaffold.sql. Export billing_* first if any
-- paid history must be retained. Founder comps (0038) are unaffected.
drop function if exists public.billing_apply_subscription(
  text, text, boolean, uuid, text, text, text, text, text, text,
  timestamptz, timestamptz, boolean);
drop function if exists public.get_my_billing();
-- Expire paid entitlements created by billing sync before dropping mirror.
update public.premium_entitlements
   set status = 'expired', updated_at = now()
 where source = 'paid' and status = 'active';
drop table if exists public.billing_events;
drop table if exists public.billing_subscriptions;
drop table if exists public.billing_customers;
drop table if exists public.billing_config;

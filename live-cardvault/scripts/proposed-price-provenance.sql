-- PROPOSAL ONLY. Do not apply to production until provider terms and migration are reviewed.
-- Keeps source permission evidence separate from individual price observations.
-- Historical rows remain unverified and source_registry_id/sale_status stay NULL.

begin;

create table if not exists public.price_source_registry (
  id uuid primary key default gen_random_uuid(),
  provider_key text not null unique,
  display_name text not null,
  terms_url text not null check (terms_url like 'https://%'),
  terms_checked_at timestamptz not null,
  commercial_display_allowed boolean not null default false,
  storage_allowed boolean not null default false,
  redistribution_allowed boolean not null default false,
  attribution_required boolean not null default false,
  attribution_text text,
  cache_policy text,
  approved_for_import boolean not null default false,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  reviewer_notes text,
  created_at timestamptz not null default now(),
  constraint price_source_registry_approval_evidence
    check (not approved_for_import or (
      commercial_display_allowed
      and storage_allowed
      and reviewed_by is not null
      and reviewed_at is not null
    ))
);

alter table public.price_source_registry enable row level security;

alter table public.price_observations
  add column if not exists source_registry_id uuid
  references public.price_source_registry(id) on delete restrict;

alter table public.price_observations
  add column if not exists sale_status text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'price_observations_sale_status_check'
      and conrelid = 'public.price_observations'::regclass
  ) then
    alter table public.price_observations
      add constraint price_observations_sale_status_check
      check (sale_status is null or sale_status in ('completed', 'active', 'estimate', 'unknown'));
  end if;
end $$;

alter table public.price_observations
  add column if not exists verified_by uuid references auth.users(id) on delete set null;

alter table public.price_observations
  add column if not exists verified_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'price_observations_verified_evidence_check'
      and conrelid = 'public.price_observations'::regclass
  ) then
    alter table public.price_observations
      add constraint price_observations_verified_evidence_check
      check (
        is_verified = false
        or (
          source_registry_id is not null
          and verified_by is not null
          and verified_at is not null
        )
      );
  end if;
end $$;

create index if not exists price_observations_source_registry_idx
  on public.price_observations(source_registry_id);

commit;

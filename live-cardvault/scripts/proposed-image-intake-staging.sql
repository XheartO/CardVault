-- PROPOSAL ONLY. Do not apply to production until reviewed.
-- Creates a private staging path for contributor-submitted/licensed images.
-- Approved images are copied by a trusted server-side moderator into the
-- existing public card-images bucket only after rights review.

begin;

create table if not exists public.card_image_submissions (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.cards(id) on delete restrict,
  variant_id uuid references public.card_variants(id) on delete restrict,
  submitted_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  side text not null check (side in ('front', 'back')),
  storage_path text not null unique,
  source_type text not null check (
    source_type in ('user_submitted', 'licensed', 'public_domain', 'permission_granted')
  ),
  license text,
  evidence_url text,
  attribution_url text,
  rights_confirmed boolean not null default false,
  reuse_consent boolean not null default false,
  review_status text not null default 'pending_review' check (
    review_status in ('pending_review', 'approved', 'rejected', 'restricted', 'removed')
  ),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  approved_image_id uuid references public.card_images(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint card_image_submissions_evidence_https
    check (evidence_url is null or evidence_url like 'https://%'),
  constraint card_image_submissions_attribution_https
    check (attribution_url is null or attribution_url like 'https://%'),
  constraint card_image_submissions_user_consent
    check (source_type <> 'user_submitted' or (rights_confirmed and reuse_consent)),
  constraint card_image_submissions_licensed_evidence
    check (source_type = 'user_submitted' or (license is not null and evidence_url like 'https://%'))
);

alter table public.card_image_submissions enable row level security;

drop policy if exists card_image_submissions_insert_own on public.card_image_submissions;
create policy card_image_submissions_insert_own
on public.card_image_submissions
for insert to authenticated
with check (
  submitted_by = (select auth.uid())
  and review_status = 'pending_review'
  and reviewed_by is null
  and reviewed_at is null
  and storage_path like ((select auth.uid())::text || '/%')
);

drop policy if exists card_image_submissions_select_own on public.card_image_submissions;
create policy card_image_submissions_select_own
on public.card_image_submissions
for select to authenticated
using (submitted_by = (select auth.uid()));

-- No authenticated UPDATE/DELETE policy is intentionally created.
-- Moderation, approval, removal, and publication must use a trusted server-side
-- workflow. The service-role key must never be placed in the client.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'card-image-submissions',
  'card-image-submissions',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

drop policy if exists card_image_submissions_upload_own on storage.objects;
create policy card_image_submissions_upload_own
on storage.objects
for insert to authenticated
with check (
  bucket_id = 'card-image-submissions'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists card_image_submissions_read_own on storage.objects;
create policy card_image_submissions_read_own
on storage.objects
for select to authenticated
using (
  bucket_id = 'card-image-submissions'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

commit;

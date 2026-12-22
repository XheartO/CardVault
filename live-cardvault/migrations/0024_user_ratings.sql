-- 0024_user_ratings.sql — buyer/seller 5-star ratings (Dec 21, 2026)
-- Two separate ratings per account: as a buyer and as a seller.
-- Reviews only ever attach to a COMPLETED marketplace transaction,
-- only from the counterparty, once per transaction per reviewer.
-- No fake/seed ratings: aggregates read "No ratings yet" until real
-- completed deals are reviewed. Marketplace checkout writes
-- marketplace_transactions rows when it ships; until then the tables
-- exist, are RLS-locked, and every profile honestly shows no ratings.

create table if not exists public.marketplace_transactions (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid references public.listings(id) on delete set null,
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending','paid','shipped','completed','cancelled','refunded','disputed')),
  amount numeric check (amount is null or amount >= 0),
  currency text not null default 'USD',
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  check (buyer_id <> seller_id)
);
create index if not exists marketplace_tx_buyer_idx
  on public.marketplace_transactions (buyer_id, status);
create index if not exists marketplace_tx_seller_idx
  on public.marketplace_transactions (seller_id, status);

create table if not exists public.user_reviews (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.marketplace_transactions(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id) on delete cascade,
  reviewee_id uuid not null references public.profiles(id) on delete cascade,
  -- Which hat the REVIEWEE was wearing in this transaction.
  rated_role text not null check (rated_role in ('buyer','seller')),
  rating int not null check (rating between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 1000),
  created_at timestamptz not null default now(),
  check (reviewer_id <> reviewee_id),
  unique (transaction_id, reviewer_id)
);
create index if not exists user_reviews_reviewee_idx
  on public.user_reviews (reviewee_id, rated_role, created_at desc);

alter table public.marketplace_transactions enable row level security;
alter table public.user_reviews enable row level security;

-- Participants can read their own transactions; nobody writes directly
-- (checkout/server paths own writes when marketplace ships).
drop policy if exists marketplace_tx_select_participant on public.marketplace_transactions;
create policy marketplace_tx_select_participant
  on public.marketplace_transactions for select to authenticated
  using (buyer_id = auth.uid() or seller_id = auth.uid());

-- Reviews are public to signed-in members (that is their point);
-- writes only through submit_user_review below.
drop policy if exists user_reviews_select_authenticated on public.user_reviews;
create policy user_reviews_select_authenticated
  on public.user_reviews for select to authenticated
  using (true);

create or replace function public.submit_user_review(
  p_transaction_id uuid,
  p_rating int,
  p_comment text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tx public.marketplace_transactions%rowtype;
  v_reviewee uuid;
  v_role text;
  v_id uuid;
begin
  if auth.uid() is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'rating must be 1-5';
  end if;
  select * into v_tx from public.marketplace_transactions
   where id = p_transaction_id for update;
  if not found then
    raise exception 'transaction not found' using errcode = 'P0002';
  end if;
  if v_tx.status <> 'completed' then
    raise exception 'only completed transactions can be reviewed';
  end if;
  -- Reviewer must be one side; reviewee is the other side, rated in
  -- the role they played. Self-rating is impossible by construction.
  if auth.uid() = v_tx.buyer_id then
    v_reviewee := v_tx.seller_id; v_role := 'seller';
  elsif auth.uid() = v_tx.seller_id then
    v_reviewee := v_tx.buyer_id; v_role := 'buyer';
  else
    raise exception 'only the buyer or seller can review this transaction'
      using errcode = '42501';
  end if;
  insert into public.user_reviews
    (transaction_id, reviewer_id, reviewee_id, rated_role, rating, comment)
  values
    (p_transaction_id, auth.uid(), v_reviewee, v_role, p_rating,
     nullif(btrim(coalesce(p_comment, '')), ''))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'reviewee_id', v_reviewee,
                            'rated_role', v_role, 'rating', p_rating);
exception when unique_violation then
  raise exception 'you already reviewed this transaction';
end $$;

create or replace function public.get_user_ratings(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'user_id', p_user_id,
    'buyer', jsonb_build_object(
      'average', (select round(avg(rating)::numeric, 2) from public.user_reviews
                   where reviewee_id = p_user_id and rated_role = 'buyer'),
      'count', (select count(*) from public.user_reviews
                 where reviewee_id = p_user_id and rated_role = 'buyer')),
    'seller', jsonb_build_object(
      'average', (select round(avg(rating)::numeric, 2) from public.user_reviews
                   where reviewee_id = p_user_id and rated_role = 'seller'),
      'count', (select count(*) from public.user_reviews
                 where reviewee_id = p_user_id and rated_role = 'seller')))
$$;

revoke all on function public.submit_user_review(uuid, int, text) from public, anon;
revoke all on function public.get_user_ratings(uuid) from public, anon;
grant execute on function public.submit_user_review(uuid, int, text) to authenticated;
grant execute on function public.get_user_ratings(uuid) to authenticated;

comment on table public.user_reviews is
  'Buyer/seller 5-star reviews, completed transactions only, counterparty-only, one per transaction (0024).';

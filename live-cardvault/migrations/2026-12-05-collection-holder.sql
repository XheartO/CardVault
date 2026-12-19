-- Holder gets its own column (was folded into notes). Private to the owner:
-- get_public_collection does not return it.
alter table public.collection_items add column if not exists holder text;

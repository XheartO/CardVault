-- Facebook-style profile cover (Dec 24, 2026): chosen default path or
-- uploaded cover URL. Nullable; existing RLS on profiles governs writes.
alter table public.profiles add column if not exists cover_url text;

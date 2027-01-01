-- 0051 founder signup blocklist (staged Preview; apply on promotion)
create table if not exists public.founder_signup_blocklist (
  id uuid primary key default gen_random_uuid(),
  blocked_name text not null,
  normalized_name text not null unique,
  decline_message text not null,
  created_at timestamptz not null default now()
);
alter table public.founder_signup_blocklist enable row level security;
revoke all on table public.founder_signup_blocklist from public, anon, authenticated;
insert into public.founder_signup_blocklist (blocked_name, normalized_name, decline_message)
values ('Joseph Celio', 'josephcelio',
  'Your returned Michael Jordan''s 1990s hoops + MY Collx account ban = FUCK YOU !')
on conflict (normalized_name) do update set decline_message = excluded.decline_message;
comment on table public.founder_signup_blocklist is
  'Founder-only signup decline list (0051). RPC-only; no client access.';

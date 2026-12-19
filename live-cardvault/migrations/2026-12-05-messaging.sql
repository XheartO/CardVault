-- Direct messages between collectors, with block, report and a send limit.
-- Signed-in users only. Both sides need a claimed username.
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (sender_id <> recipient_id)
);
create index messages_sender_idx on public.messages (sender_id, created_at desc);
create index messages_recipient_idx on public.messages (recipient_id, created_at desc);

create table public.user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

-- Reports keep a copy of the text. Only the project owner can read them.
create table public.message_reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text check (char_length(reason) <= 500),
  message_body text,
  created_at timestamptz not null default now(),
  unique (message_id, reporter_id)
);

alter table public.messages enable row level security;
alter table public.user_blocks enable row level security;
alter table public.message_reports enable row level security;

revoke all on public.messages, public.user_blocks, public.message_reports from public, anon, authenticated;
grant select on public.messages to authenticated;
grant insert (sender_id, recipient_id, body) on public.messages to authenticated;
grant update (read_at) on public.messages to authenticated;
grant select, insert, delete on public.user_blocks to authenticated;
grant insert (message_id, reporter_id, reason) on public.message_reports to authenticated;

create policy messages_select_participant on public.messages for select to authenticated
  using ((select auth.uid()) in (sender_id, recipient_id));
create policy messages_insert_own on public.messages for insert to authenticated
  with check (sender_id = (select auth.uid()));
create policy messages_mark_read on public.messages for update to authenticated
  using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()));

create policy user_blocks_select_own on public.user_blocks for select to authenticated
  using (blocker_id = (select auth.uid()));
create policy user_blocks_insert_own on public.user_blocks for insert to authenticated
  with check (blocker_id = (select auth.uid()));
create policy user_blocks_delete_own on public.user_blocks for delete to authenticated
  using (blocker_id = (select auth.uid()));

create policy message_reports_insert_received on public.message_reports for insert to authenticated
  with check (
    reporter_id = (select auth.uid())
    and exists (select 1 from public.messages m where m.id = message_id and m.recipient_id = (select auth.uid()))
  );

-- Rules that must see other people's rows run in a trigger, not in the app.
create function public.check_new_message() returns trigger
language plpgsql security definer set search_path = '' as $f$
begin
  if (select count(*) from public.profiles p
      where p.id in (new.sender_id, new.recipient_id) and p.username is not null) < 2 then
    raise exception 'Both people need a username to message' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.user_blocks b
             where (b.blocker_id = new.sender_id and b.blocked_id = new.recipient_id)
                or (b.blocker_id = new.recipient_id and b.blocked_id = new.sender_id)) then
    raise exception 'You can''t message this collector' using errcode = 'P0001';
  end if;
  -- one send at a time per sender, so parallel requests can't beat the limit
  perform pg_advisory_xact_lock(hashtext(new.sender_id::text));
  if (select count(*) from public.messages m
      where m.sender_id = new.sender_id and m.created_at > now() - interval '1 minute') >= 20 then
    raise exception 'You''re sending messages too fast. Wait a minute.' using errcode = 'P0001';
  end if;
  new.created_at := now();
  new.read_at := null;
  return new;
end $f$;
revoke execute on function public.check_new_message() from public, anon, authenticated;
create trigger messages_check before insert on public.messages
  for each row execute function public.check_new_message();

create function public.copy_reported_message() returns trigger
language plpgsql security definer set search_path = '' as $f$
begin
  select m.body into new.message_body from public.messages m where m.id = new.message_id;
  return new;
end $f$;
revoke execute on function public.copy_reported_message() from public, anon, authenticated;
create trigger message_reports_copy before insert on public.message_reports
  for each row execute function public.copy_reported_message();

-- 0048: collection items keep the user's own scan photo(s) (Travis Dec 29 2026).
-- "Users' scanned photos when adding a card to collection must be saved,
-- used to improve the scanner, and show when clicking the card."
--
-- Before: collection_items only held scan_session_id (whichever side's
-- session saved the card); the detail view showed the catalog image, the
-- grid guessed from the last 100 scan-history rows, the other side's photo
-- was unlinked, the 90-day purge (0017) would delete a collection photo,
-- and saved_to_collection feedback/exemplar creation was a fire-and-forget
-- client call that could silently never land.
--
-- Now:
--  * collection_items stores front/back scan session ids + the private
--    card-scans storage paths of the user's photos (paths only; the bucket
--    stays private, own-folder SELECT only, client re-signs for 1h).
--  * add_scanned_card_to_collection() accepts optional front/back session
--    ids (old clients omitting them keep working: the saving session is
--    treated as the front/primary photo), verifies ownership, and in the
--    same transaction records saved_to_collection feedback + positive
--    (and, when the prediction was wrong, negative) scan_exemplars for
--    BOTH sides — anti-poisoning activation rules in 0040/0041 unchanged.
--  * The 90-day purge exempts photos referenced by a collection item.
--  * Existing scan-saved items are backfilled from their scan session
--    (4 rows at apply time; one light UPDATE, no cron/backfill job).
-- Marketplace listing photos stay separate (listing-photos bucket); a
-- collection photo is never exposed to other users by this migration.
-- Worker RPC grants untouched; nothing re-granted to anon.

alter table public.collection_items
  add column if not exists front_scan_session_id uuid
    references public.scan_sessions(id) on delete set null,
  add column if not exists back_scan_session_id uuid
    references public.scan_sessions(id) on delete set null,
  add column if not exists user_photo_front_path text,
  add column if not exists user_photo_back_path text;

create unique index if not exists collection_items_back_scan_session_unique
  on public.collection_items (back_scan_session_id)
  where back_scan_session_id is not null;
create index if not exists collection_items_user_photo_front_idx
  on public.collection_items (user_photo_front_path)
  where user_photo_front_path is not null;
create index if not exists collection_items_user_photo_back_idx
  on public.collection_items (user_photo_back_path)
  where user_photo_back_path is not null;

comment on column public.collection_items.user_photo_front_path is
  'Private card-scans storage path of the owner''s front scan photo (0048). Owner-only via collection RLS + own-folder storage policy; sign before display.';
comment on column public.collection_items.user_photo_back_path is
  'Private card-scans storage path of the owner''s back scan photo (0048). Owner-only; sign before display.';

-- Backfill existing scan-saved items (light: collection is tiny).
update public.collection_items ci
   set front_scan_session_id = ci.scan_session_id,
       user_photo_front_path = substring(s.photo_url from '/object/(?:sign|public)/card-scans/([^?]+)')
  from public.scan_sessions s
 where s.id = ci.scan_session_id
   and ci.user_photo_front_path is null
   and s.photo_url is not null;

-- Replace the 0032 RPC: same checks, + front/back photos + in-transaction
-- saved_to_collection feedback/exemplars. Extra params default null so
-- production clients calling with the old named args keep working.
drop function if exists public.add_scanned_card_to_collection(
  uuid, uuid, text, text, text, text, text, numeric, text);

create or replace function public.add_scanned_card_to_collection(
  p_scan_session_id uuid,
  p_card_id uuid,
  p_holder text default null,
  p_grade_company text default null,
  p_grade text default null,
  p_certification_number text default null,
  p_condition text default null,
  p_purchase_price numeric default null,
  p_notes text default null,
  p_front_scan_session_id uuid default null,
  p_back_scan_session_id uuid default null)
returns public.collection_items
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_scan public.scan_sessions%rowtype;
  v_card public.cards%rowtype;
  v_item public.collection_items%rowtype;
  v_ocr_number text;
  v_ocr_name text;
  v_front_id uuid := p_front_scan_session_id;
  v_back_id uuid := p_back_scan_session_id;
  v_front_path text;
  v_back_path text;
  v_side record;
  v_feedback_id uuid;
  v_predicted uuid;
  v_category text;
begin
  if v_uid is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_scan_session_id is null or p_card_id is null then
    raise exception 'scan this card to add it to your collection';
  end if;
  select * into v_scan from public.scan_sessions
   where id = p_scan_session_id and user_id = v_uid;
  if not found then
    raise exception 'scan not found for your account' using errcode = '42501';
  end if;
  if v_scan.status <> 'done' then
    raise exception 'scan has not finished identifying this card';
  end if;
  select * into v_card from public.cards where id = p_card_id;
  if not found then
    raise exception 'card not found' using errcode = 'P0002';
  end if;
  v_ocr_number := nullif(btrim(coalesce(v_scan.candidates #>> '{ocr,number}', '')), '');
  v_ocr_name := nullif(btrim(coalesce(v_scan.candidates #>> '{ocr,name}', '')), '');
  if not (
    v_scan.identified_card_id = p_card_id
    or exists (
      select 1 from jsonb_array_elements(coalesce(v_scan.candidates -> 'top3', '[]'::jsonb)) e
       where e ->> 'card_id' = p_card_id::text)
    or (v_ocr_number is not null and v_ocr_name is not null
        and lower(btrim(coalesce(v_card.card_number, ''))) = lower(v_ocr_number)
        and (lower(coalesce(v_card.subject_name, '')) like '%' || lower(v_ocr_name) || '%'
             or lower(coalesce(v_card.name, '')) like '%' || lower(v_ocr_name) || '%'
             or lower(v_ocr_name) like '%' || lower(coalesce(v_card.subject_name, v_card.name, '')) || '%'))
  ) then
    raise exception 'that card does not match this scan — scan the card you own';
  end if;
  if nullif(btrim(coalesce(p_grade_company, '')), '') is not null
     and nullif(btrim(coalesce(p_certification_number, '')), '') is null then
    raise exception 'graded cards need a certification number';
  end if;
  if p_purchase_price is not null and p_purchase_price < 0 then
    raise exception 'purchase price cannot be negative';
  end if;

  -- Resolve the user's photo(s). No sides given (old client / single
  -- scan): the saving session is the primary photo.
  if v_front_id is null and v_back_id is null then
    v_front_id := p_scan_session_id;
  end if;
  if v_back_id is not null and v_back_id = v_front_id then
    v_back_id := null;
  end if;
  if p_scan_session_id is distinct from v_front_id
     and p_scan_session_id is distinct from v_back_id then
    raise exception 'photo scans do not match this save' using errcode = '42501';
  end if;
  for v_side in
    select x.side, s.*
      from (values ('front', v_front_id), ('back', v_back_id)) as x(side, sid)
      join public.scan_sessions s on s.id = x.sid and s.user_id = v_uid
     where x.sid is not null
  loop
    if v_side.status <> 'done' then
      raise exception 'scan has not finished identifying this card';
    end if;
    -- Only ever store a path inside the owner's own folder.
    if v_side.side = 'front' then
      v_front_path := substring(v_side.photo_url from '/object/(?:sign|public)/card-scans/([^?]+)');
      if v_front_path is not null and split_part(v_front_path, '/', 1) <> v_uid::text then
        v_front_path := null;
      end if;
    else
      v_back_path := substring(v_side.photo_url from '/object/(?:sign|public)/card-scans/([^?]+)');
      if v_back_path is not null and split_part(v_back_path, '/', 1) <> v_uid::text then
        v_back_path := null;
      end if;
    end if;
  end loop;
  if (v_front_id is not null and not exists (
        select 1 from public.scan_sessions where id = v_front_id and user_id = v_uid))
     or (v_back_id is not null and not exists (
        select 1 from public.scan_sessions where id = v_back_id and user_id = v_uid)) then
    raise exception 'scan not found for your account' using errcode = '42501';
  end if;

  insert into public.collection_items
    (user_id, card_id, scan_session_id, front_scan_session_id,
     back_scan_session_id, user_photo_front_path, user_photo_back_path,
     quantity, holder, grade_company, grade, certification_number,
     condition, purchase_price, notes)
  values
    (v_uid, p_card_id, p_scan_session_id, v_front_id, v_back_id,
     v_front_path, v_back_path, 1,
     nullif(btrim(coalesce(p_holder, '')), ''),
     nullif(btrim(coalesce(p_grade_company, '')), ''),
     nullif(btrim(coalesce(p_grade, '')), ''),
     nullif(btrim(coalesce(p_certification_number, '')), ''),
     nullif(btrim(coalesce(p_condition, '')), ''),
     p_purchase_price,
     nullif(btrim(coalesce(p_notes, '')), ''))
  returning * into v_item;

  -- Scanner learning, same transaction (0040/0041 rules unchanged):
  -- saved_to_collection feedback + exemplar candidate for each side, so a
  -- save reliably feeds the pipeline even if the client's fire-and-forget
  -- feedback call never lands. Idempotent against that client call.
  v_category := v_card.category;
  for v_side in
    select s.* from public.scan_sessions s
     where s.id in (v_front_id, v_back_id) and s.user_id = v_uid
  loop
    begin v_predicted := nullif(v_side.candidates->'top3'->0->>'card_id','')::uuid;
    exception when others then v_predicted := v_side.identified_card_id; end;

    insert into public.scan_feedback (
      scan_session_id, user_id, action, chosen_card_id, slabbed,
      predicted_card_id, predicted_confidence, top3, category, ocr_text, photo_url)
    values (
      v_side.id, v_uid, 'saved_to_collection', p_card_id,
      nullif(btrim(coalesce(p_grade_company, '')), '') is not null,
      v_predicted, v_side.confidence, v_side.candidates->'top3',
      v_category, v_side.ocr_text, v_side.photo_url)
    on conflict (scan_session_id, action, coalesce(chosen_card_id,'00000000-0000-0000-0000-000000000000'::uuid))
    do nothing
    returning id into v_feedback_id;
    if v_feedback_id is null then
      select f.id into v_feedback_id from public.scan_feedback f
       where f.scan_session_id = v_side.id and f.action = 'saved_to_collection'
         and f.chosen_card_id = p_card_id;
    end if;

    if v_side.photo_url is not null then
      insert into public.scan_exemplars (
        feedback_id, scan_session_id, user_id, card_id, category, photo_url)
      values (v_feedback_id, v_side.id, v_uid, p_card_id, v_category, v_side.photo_url)
      on conflict (scan_session_id, card_id, polarity) do nothing;
      if v_predicted is not null and v_predicted <> p_card_id then
        insert into public.scan_exemplars (
          feedback_id, scan_session_id, user_id, card_id, chosen_card_id,
          category, photo_url, polarity)
        values (v_feedback_id, v_side.id, v_uid, v_predicted, p_card_id,
                v_category, v_side.photo_url, 'negative')
        on conflict (scan_session_id, card_id, polarity) do nothing;
      end if;
    end if;
  end loop;
  if not exists (select 1 from public.scan_calibration
                  where updated_at > now() - interval '10 minutes') then
    perform public.scan_calibration_refresh();
  end if;

  return v_item;
exception
  when unique_violation then
    raise exception 'this scan was already added to your collection';
end $$;

revoke all on function public.add_scanned_card_to_collection(
  uuid, uuid, text, text, text, text, text, numeric, text, uuid, uuid) from public, anon;
grant execute on function public.add_scanned_card_to_collection(
  uuid, uuid, text, text, text, text, text, numeric, text, uuid, uuid) to authenticated;

-- Photo identity is immutable, like card/user/scan (0032 guard, extended).
create or replace function public.collection_items_guard_update()
returns trigger
language plpgsql set search_path = public, pg_temp
as $$
begin
  -- Photo links may be filled once from null (0048 backfill / repair),
  -- never changed or cleared afterwards; a filled path must be the
  -- owner's own card-scans folder.
  if new.user_id <> old.user_id or new.card_id <> old.card_id
     or new.scan_session_id is distinct from old.scan_session_id
     or (old.front_scan_session_id is not null
         and new.front_scan_session_id is distinct from old.front_scan_session_id)
     or (old.back_scan_session_id is not null
         and new.back_scan_session_id is distinct from old.back_scan_session_id)
     or (old.user_photo_front_path is not null
         and new.user_photo_front_path is distinct from old.user_photo_front_path)
     or (old.user_photo_back_path is not null
         and new.user_photo_back_path is distinct from old.user_photo_back_path)
     or (new.user_photo_front_path is not null
         and split_part(new.user_photo_front_path, '/', 1) <> new.user_id::text)
     or (new.user_photo_back_path is not null
         and split_part(new.user_photo_back_path, '/', 1) <> new.user_id::text) then
    raise exception 'collection item identity cannot be changed';
  end if;
  if new.quantity > old.quantity then
    raise exception 'scan each copy to add it — quantity cannot be increased by editing';
  end if;
  return new;
end $$;

-- 90-day purge (0017) must never delete a photo a collection item shows.
create or replace function public.expired_scan_photos(p_limit integer default 500)
returns table (storage_path text, object_created_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.assert_scan_worker();
  return query
    select o.name, o.created_at
    from storage.objects o
    where o.bucket_id = 'card-scans'
      and o.created_at < now() - interval '90 days'
      and not exists (
        select 1 from public.collection_items ci
         where ci.user_photo_front_path = o.name
            or ci.user_photo_back_path = o.name)
    order by o.created_at asc
    limit least(greatest(coalesce(p_limit, 500), 1), 1000);
end $$;

revoke all on function public.expired_scan_photos(integer) from public, anon;
grant execute on function public.expired_scan_photos(integer) to authenticated;

create or replace function public.record_scan_photo_purge(p_paths text[])
returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare
  v_path text;
  v_created timestamptz;
  v_sessions integer;
  v_images integer;
  v_recorded integer := 0;
  v_skipped integer := 0;
begin
  perform public.assert_scan_worker();
  if p_paths is null then
    return jsonb_build_object('recorded', 0, 'skipped', 0);
  end if;

  foreach v_path in array p_paths loop
    -- Collection photos are kept for as long as the item exists (0048).
    if exists (select 1 from public.collection_items ci
                where ci.user_photo_front_path = v_path
                   or ci.user_photo_back_path = v_path) then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    select o.created_at into v_created
    from storage.objects o
    where o.bucket_id = 'card-scans' and o.name = v_path;

    if found and v_created >= now() - interval '90 days' then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    update public.scan_sessions s
       set photo_url = null
     where s.photo_url like '%/object/sign/card-scans/'
           || replace(replace(replace(v_path, '\', '\\'), '%', '\%'), '_', '\_')
           || '%';
    get diagnostics v_sessions = row_count;

    delete from public.scan_images i where i.storage_path = v_path;
    get diagnostics v_images = row_count;

    insert into public.scan_photo_purge_log
      (storage_path, object_created_at, sessions_unlinked, scan_images_deleted)
    values (v_path, v_created, v_sessions, v_images)
    on conflict (storage_path) do nothing;

    v_recorded := v_recorded + 1;
  end loop;

  return jsonb_build_object('recorded', v_recorded, 'skipped', v_skipped);
end $$;

revoke all on function public.record_scan_photo_purge(text[]) from public, anon;
grant execute on function public.record_scan_photo_purge(text[]) to authenticated;

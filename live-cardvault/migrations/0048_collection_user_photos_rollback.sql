-- Rollback for 0048_collection_user_photos.sql.
-- WARNING: drops the stored user-photo paths/session links (the photo
-- files themselves stay in the private card-scans bucket and fall back
-- under the plain 90-day purge). Feedback/exemplar rows created by saves
-- are kept — they are scanner-learning history, not 0048 state.
drop function if exists public.add_scanned_card_to_collection(
  uuid, uuid, text, text, text, text, text, numeric, text, uuid, uuid);

create or replace function public.add_scanned_card_to_collection(
  p_scan_session_id uuid,
  p_card_id uuid,
  p_holder text default null,
  p_grade_company text default null,
  p_grade text default null,
  p_certification_number text default null,
  p_condition text default null,
  p_purchase_price numeric default null,
  p_notes text default null)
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
  insert into public.collection_items
    (user_id, card_id, scan_session_id, quantity, holder, grade_company,
     grade, certification_number, condition, purchase_price, notes)
  values
    (v_uid, p_card_id, p_scan_session_id, 1,
     nullif(btrim(coalesce(p_holder, '')), ''),
     nullif(btrim(coalesce(p_grade_company, '')), ''),
     nullif(btrim(coalesce(p_grade, '')), ''),
     nullif(btrim(coalesce(p_certification_number, '')), ''),
     nullif(btrim(coalesce(p_condition, '')), ''),
     p_purchase_price,
     nullif(btrim(coalesce(p_notes, '')), ''))
  returning * into v_item;
  return v_item;
exception
  when unique_violation then
    raise exception 'this scan was already added to your collection';
end $$;

revoke all on function public.add_scanned_card_to_collection(
  uuid, uuid, text, text, text, text, text, numeric, text) from public, anon;
grant execute on function public.add_scanned_card_to_collection(
  uuid, uuid, text, text, text, text, text, numeric, text) to authenticated;


create or replace function public.collection_items_guard_update()
returns trigger
language plpgsql set search_path = public, pg_temp
as $$
begin
  if new.user_id <> old.user_id or new.card_id <> old.card_id
     or new.scan_session_id is distinct from old.scan_session_id then
    raise exception 'collection item identity cannot be changed';
  end if;
  if new.quantity > old.quantity then
    raise exception 'scan each copy to add it — quantity cannot be increased by editing';
  end if;
  return new;
end $$;


create or replace function public.expired_scan_photos(p_limit integer default 500)
returns table (storage_path text, object_created_at timestamptz)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.assert_scan_worker();
  return query
    select o.name, o.created_at
    from storage.objects o
    where o.bucket_id = 'card-scans'
      and o.created_at < now() - interval '90 days'
    order by o.created_at asc
    limit least(greatest(coalesce(p_limit, 500), 1), 1000);
end $$;

revoke all on function public.expired_scan_photos(integer) from public, anon;
grant execute on function public.expired_scan_photos(integer) to authenticated;

create or replace function public.record_scan_photo_purge(p_paths text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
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

alter table public.collection_items
  drop column if exists user_photo_back_path,
  drop column if exists user_photo_front_path,
  drop column if exists back_scan_session_id,
  drop column if exists front_scan_session_id;

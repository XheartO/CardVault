-- 0032: scan-only collection adds (anti-fraud, Travis Dec 22 2026).
-- Catalog/manual adds inflated collection values and enabled scams.
-- Now: direct client INSERT into collection_items is revoked; the only
-- member path is add_scanned_card_to_collection(), which verifies the
-- caller owns a completed scan and the card is that scan's identified /
-- top-3 / OCR number+name matched card. One copy per scan session.
-- Existing collections untouched. Marketplace delivery transfer (a
-- security-definer function) still inserts for the buyer — a real sale.
-- Quantity cannot be increased by editing; card/user are immutable.

alter table public.collection_items
  add column if not exists scan_session_id uuid
    references public.scan_sessions(id) on delete set null;

create unique index if not exists collection_items_scan_session_unique
  on public.collection_items (scan_session_id)
  where scan_session_id is not null;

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

-- No direct member inserts anymore (RPC above is the only add path).
revoke insert on public.collection_items from anon, authenticated;
drop policy if exists collection_items_insert_own on public.collection_items;

-- Editing cannot inflate: quantity never increases, card/user/scan fixed.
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

drop trigger if exists collection_items_guard_update on public.collection_items;
create trigger collection_items_guard_update
  before update on public.collection_items
  for each row execute function public.collection_items_guard_update();

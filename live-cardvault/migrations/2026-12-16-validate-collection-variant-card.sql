-- Keep collection variant ownership tied to the selected base card.
-- The variant_id FK alone only proves that the variant exists; this trigger
-- also proves that it belongs to the same card_id on the collection row.
-- Safe to apply repeatedly and does not rewrite existing collection records.

create or replace function public.enforce_collection_variant_card_match()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $function$
begin
  if new.variant_id is not null and not exists (
    select 1
    from public.card_variants v
    where v.id = new.variant_id
      and v.card_id = new.card_id
  ) then
    raise exception 'Selected variant does not belong to this card'
      using errcode = '23514';
  end if;

  return new;
end;
$function$;

drop trigger if exists collection_items_variant_card_match on public.collection_items;

create trigger collection_items_variant_card_match
before insert or update of card_id, variant_id
on public.collection_items
for each row
execute function public.enforce_collection_variant_card_match();

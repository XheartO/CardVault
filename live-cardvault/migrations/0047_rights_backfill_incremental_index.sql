-- 0047: make the rights backfill genuinely incremental.
-- The previous function ordered unreviewed rows without a partial index,
-- then counted every remaining row after each batch. It also tried to
-- raise statement_timeout from inside the statement already being timed,
-- which cannot extend that statement's deadline.
select cron.unschedule('rights-backfill-0046')
 where exists (select 1 from cron.job where jobname = 'rights-backfill-0046');

create index if not exists card_images_rights_unreviewed_id_idx
  on public.card_images (id)
  where rights_reviewed_at is null;

create or replace function public.rights_backfill_batch(p_limit integer default 250)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $function$
declare
  v_done integer;
begin
  if not pg_try_advisory_xact_lock(hashtext('rights_backfill_0046')) then
    return -1;
  end if;

  update public.card_images ci set
    rights_tier = s.rights_tier,
    display_scope = s.display_scope,
    source_name = s.source_name,
    source_url = ci.attribution_url,
    rights_basis = case
      when s.rights_tier = 'T4' and s.category = 'onepiece' and ci.side = 'front'
        then 'SAMPLE-watermarked front (Dec 25/29 audits); replacement queue Q1'
      when s.rights_tier = 'T4'
        then 'Listing-derived / slab-label source; quarantine queue Q2'
      when s.rights_tier = 'T1' and s.category = 'magic'
        then 'WotC Fan Content Policy via Scryfall; free access only, unofficial notice required'
      when s.rights_tier = 'T1' and s.category = 'lorcana'
        then 'Ravensburger Community Code via Lorcast; free access only, exact notice required'
      when s.rights_tier = 'T1' and s.category = 'flesh-and-blood'
        then 'Legend Story Studios published permission; © line + disclaimer required'
      else null end,
    attribution_text = case
      when s.category = 'magic'
        then 'Unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.'
      when s.category = 'lorcana'
        then 'Disney Lorcana: this content uses trademarks and/or copyrights associated with Disney Lorcana TCG, used under Ravensburger''s Community Code. IridesMint is expressly prohibited from charging you to use or access this content. Not published or endorsed by Disney or Ravensburger.'
      when s.category = 'flesh-and-blood'
        then '© Legend Story Studios. Flesh and Blood™ is a trademark of Legend Story Studios. IridesMint is not affiliated with or endorsed by Legend Story Studios.'
      else null end,
    rights_reviewed_at = now(),
    rights_reviewed_by = '0047-backfill-dec29'
  from (
    select ci2.id, c.category, rc.rights_tier, rc.display_scope, rc.source_name
      from public.card_images ci2
      join public.cards c on c.id = ci2.card_id
      cross join lateral public.rights_classify(
        c.category, ci2.side, ci2.source, ci2.storage_path) rc
     where ci2.rights_reviewed_at is null
     order by ci2.id
     limit greatest(1, least(coalesce(p_limit, 250), 500))
  ) s
  where ci.id = s.id;

  get diagnostics v_done = row_count;

  -- A zero-row batch is the definitive completion signal. Avoid a full
  -- remaining-row COUNT scan on every invocation.
  if v_done = 0 then
    perform cron.unschedule('rights-backfill-0046');
  end if;

  return v_done;
end
$function$;

revoke all on function public.rights_backfill_batch(integer)
  from public, anon, authenticated;

select cron.schedule('rights-backfill-0046', '* * * * *',
  'select public.rights_backfill_batch(250)')
where not exists (select 1 from cron.job where jobname = 'rights-backfill-0046');

-- 0044_schedule_scan_photo_retention.sql
-- Enforce the 90-day private scan-photo retention described in the privacy
-- policy. The worker-only listing/recording RPCs remain unchanged; this
-- database-owned job performs the storage deletion itself.

create or replace function public.purge_expired_scan_photos(p_limit integer default 1000)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_row record;
  v_sessions integer;
  v_images integer;
  v_deleted integer := 0;
  v_skipped integer := 0;
begin
  for v_row in
    select o.name, o.created_at
      from storage.objects o
     where o.bucket_id = 'card-scans'
       and o.created_at < now() - interval '90 days'
     order by o.created_at asc
     limit least(greatest(coalesce(p_limit, 1000), 1), 1000)
     for update skip locked
  loop
    update public.scan_sessions s
       set photo_url = null
     where s.photo_url is not null
       and position('/object/sign/card-scans/' || v_row.name in s.photo_url) > 0;
    get diagnostics v_sessions = row_count;

    delete from public.scan_images i
     where i.storage_path = v_row.name;
    get diagnostics v_images = row_count;

    delete from storage.objects o
     where o.bucket_id = 'card-scans'
       and o.name = v_row.name;

    if found then
      insert into public.scan_photo_purge_log
        (storage_path, object_created_at, sessions_unlinked, scan_images_deleted)
      values
        (v_row.name, v_row.created_at, v_sessions, v_images)
      on conflict (storage_path) do nothing;
      v_deleted := v_deleted + 1;
    else
      v_skipped := v_skipped + 1;
    end if;
  end loop;

  return jsonb_build_object('deleted', v_deleted, 'skipped', v_skipped);
end
$function$;

revoke all on function public.purge_expired_scan_photos(integer) from public, anon, authenticated;

select cron.schedule(
  'purge-expired-card-scans',
  '17 * * * *',
  'select public.purge_expired_scan_photos(1000);'
);

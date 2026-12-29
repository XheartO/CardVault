-- 0051: use the verified indexed batch capacity for the rights backfill.
-- The 0047 partial index removed the full-table scan bottleneck. Increase
-- the scheduled batch from 250 to 500 while staying below the function's
-- hard cap and keeping each invocation bounded.
select cron.unschedule('rights-backfill-0046')
 where exists (select 1 from cron.job where jobname = 'rights-backfill-0046');
select cron.schedule('rights-backfill-0046', '* * * * *',
  'select public.rights_backfill_batch(500)')
where not exists (select 1 from cron.job where jobname = 'rights-backfill-0046');

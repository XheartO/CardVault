-- 0047: pause rights physical backfill (Dec 29, 2026 hotfix).
-- The every-minute rights_backfill_batch(500) cron saturated the
-- Disk IO budget (batch active 84s+ in DataFileRead) and the app
-- stopped loading after the Dec 29 promotion. Client classify
-- mirror (src/rights.js effectiveRights) makes gating exact for
-- unreviewed rows, so physical backfill is not load-critical.
-- Resume later in small spaced batches when IO budget recovers:
--   select cron.schedule('rights-backfill-0046', '*/10 * * * *',
--     'select public.rights_backfill_batch(200)');
select cron.unschedule('rights-backfill-0046')
 where exists (select 1 from cron.job where jobname = 'rights-backfill-0046');

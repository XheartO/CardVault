-- 0020_price_history_scheduler.sql — daily price-history snapshots (applied Dec 19, 2026)
--
-- Travis approved the remediation "safe list" Dec 19 15:46 MST. Migration
-- 0015 created price_history + snapshot_price_history() but no scheduler was
-- ever enabled, leaving a single 2026-12-16 snapshot (51,464 rows).
--
-- Applied live via execute_sql Dec 19, 2026:
--   create extension if not exists pg_cron;
--   select cron.schedule('price-history-daily', '10 10 * * *',
--                        $$select public.snapshot_price_history()$$);
-- 10:10 UTC = 03:10 America/Phoenix (off-peak; scanner priority, FULL HOLD
-- on ingest unaffected — this is one lightweight insert, ~85,827 rows in
-- ~6s on the verification run).
--
-- Verified Dec 19, 2026: manual run inserted 85,827 rows for 2026-12-19;
-- immediate rerun inserted 0 (idempotent per day via the 0015 unique index).
-- cron.job: jobid 1, 'price-history-daily', '10 10 * * *', active = true.
-- Next scheduled run: 2026-12-20 10:10 UTC (03:10 MST).
--
-- Monitoring: failures land in cron.job_run_details (status/return_message);
-- a missing captured_on day in price_history is the visible symptom.
--   select * from cron.job_run_details order by start_time desc limit 5;
--   select captured_on, count(*) from public.price_history group by 1 order by 1 desc limit 7;
-- Kill switch: select cron.unschedule('price-history-daily');
-- Dec 17-18, 2026 gap remains (no backfill — captured_at honesty, see 0015).

create extension if not exists pg_cron;

select cron.schedule(
  'price-history-daily',
  '10 10 * * *',
  $$select public.snapshot_price_history()$$
);

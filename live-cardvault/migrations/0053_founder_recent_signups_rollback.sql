-- Rollback for 0053_founder_recent_signups.sql.
drop function if exists public.founder_admin_set_signup_admission(uuid, boolean, text);
drop function if exists public.founder_admin_recent_signups(integer);

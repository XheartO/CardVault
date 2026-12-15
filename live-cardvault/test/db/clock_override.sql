-- TEST ONLY: lets tests choose "now". Production _progress_now() is just now().
create or replace function public._progress_now() returns timestamptz language sql stable as
$$ select coalesce((select t from public.test_clock limit 1), now()) $$;

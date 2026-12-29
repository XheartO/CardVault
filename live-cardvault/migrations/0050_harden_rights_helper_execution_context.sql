-- 0050: harden rights helper execution context.
-- rights_display_allowed reads only tables intentionally exposed through
-- read-only RLS policies. It does not need SECURITY DEFINER.
alter function public.rights_display_allowed(text,text,text,text,text)
  security invoker;
alter function public.rights_display_allowed(text,text,text,text,text)
  set search_path = pg_catalog, public, pg_temp;
alter function public.rights_classify(text,text,text,text)
  set search_path = pg_catalog, public, pg_temp;

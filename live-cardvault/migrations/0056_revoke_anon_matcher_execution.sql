-- 0056: prevent unauthenticated callers from invoking card matchers.
-- Signed-in app clients and trusted service workers retain execution.
-- Worker RPCs are intentionally unchanged and remain protected by assert_scan_worker().

revoke execute on function public.match_cards(extensions.vector, uuid[]) from public, anon;
revoke execute on function public.match_cards_scoped(extensions.vector, uuid[]) from public, anon;

grant execute on function public.match_cards(extensions.vector, uuid[]) to authenticated, service_role;
grant execute on function public.match_cards_scoped(extensions.vector, uuid[]) to authenticated, service_role;

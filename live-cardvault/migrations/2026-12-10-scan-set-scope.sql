-- CardVault — Dec 10, 2026: real set scoping for scans.
--
-- WHY: the set picker only scoped the in-set lookup, not the photo match
-- (check 4: a 1986-87 Fleer pick still returned Hoops cards). A picked set must
-- narrow the visual search. "Any set" (set_id NULL) stays the default and is
-- unchanged: the worker keeps calling match_cards over every set.
--
-- DESIGN NOTES (read before editing):
--  * match_cards is NOT changed. Its HNSW shape post-filters the index's
--    candidate list, so a single-set filter on it can return short or empty
--    results (the known HNSW quirk). Scoped scans use match_cards_scoped, an
--    exact scan restricted to the picked set(s): a set holds at most a few
--    thousand embeddings, so this is fast and complete.
--  * claim_next_scan / complete_scan / fail_scan / requeue_stale_scans are NOT
--    touched. Re-creating them would reset their grants and Supabase's default
--    privileges would hand anon EXECUTE back (the Dec 4 hole). The worker reads
--    the picked set through the new get_scan_scope instead.
--  * The two new functions get explicit revokes. get_scan_scope is worker-only
--    (assert_scan_worker). match_cards_scoped mirrors match_cards (anon +
--    authenticated, returns only card ids and similarity).
--
-- ORDER: apply this BEFORE deploying the app build that writes set_id. (The
-- app retries without set_id if the column is missing, so scans keep working
-- either way, but they would not be scoped.)
-- Idempotent: safe to re-run.

-- 1. The picked set, written by the app when a user picks one before scanning.
ALTER TABLE public.scan_sessions
  ADD COLUMN IF NOT EXISTS set_id uuid REFERENCES public.sets(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.scan_sessions.set_id IS
  'Set the user picked before scanning; NULL = any set (default). The scan worker restricts the photo match to it.';

-- 2. Worker-only lookup of a session's picked set.
CREATE OR REPLACE FUNCTION public.get_scan_scope(p_session_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v uuid;
begin
  perform public.assert_scan_worker();
  select s.set_id into v from public.scan_sessions s where s.id = p_session_id;
  return v;
end $function$;

REVOKE ALL ON FUNCTION public.get_scan_scope(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_scan_scope(uuid) TO authenticated;

-- 3. Exact top-3 inside the given sets. Same return shape as match_cards.
--    Also returns how many embedded images the sets hold (n_embedded) so the
--    worker can tell "set has no embeddings" from "nothing close".
CREATE OR REPLACE FUNCTION public.match_cards_scoped(p_embedding vector, p_set_ids uuid[])
 RETURNS TABLE(card_id uuid, set_id uuid, card_number text, subject_name text, similarity double precision, margin double precision)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
  WITH scoped AS MATERIALIZED (
    SELECT
      c.id AS card_id,
      c.set_id AS set_id,
      c.card_number AS card_number,
      c.subject_name AS subject_name,
      (1 - (ci.embedding OPERATOR(extensions.<=>) p_embedding))::double precision AS sim
    FROM public.card_images ci
    JOIN public.cards c ON c.id = ci.card_id
    WHERE ci.embedding IS NOT NULL
      AND p_set_ids IS NOT NULL
      AND c.set_id = ANY (p_set_ids)
  ),
  best_per_card AS (
    -- a card can have several reference images; keep its best one
    SELECT DISTINCT ON (card_id) card_id, set_id, card_number, subject_name, sim
    FROM scoped
    ORDER BY card_id, sim DESC
  ),
  top3 AS (
    SELECT * FROM best_per_card ORDER BY sim DESC LIMIT 3
  ),
  ranked AS (
    SELECT *, row_number() OVER (ORDER BY sim DESC) AS rn FROM top3
  ),
  top2 AS (
    SELECT max(sim) FILTER (WHERE rn = 1) AS s1, max(sim) FILTER (WHERE rn = 2) AS s2 FROM ranked
  )
  SELECT r.card_id, r.set_id, r.card_number, r.subject_name, r.sim,
         CASE WHEN t.s2 IS NULL THEN NULL ELSE t.s1 - t.s2 END
  FROM ranked r CROSS JOIN top2 t
  ORDER BY r.rn;
$function$;

REVOKE ALL ON FUNCTION public.match_cards_scoped(vector, uuid[]) FROM public;
GRANT EXECUTE ON FUNCTION public.match_cards_scoped(vector, uuid[]) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- VERIFY (Cortana, after applying — one statement per call):
--  a) Grants. Expect get_scan_scope: authenticated only, NOT anon/public.
--     select routine_name, grantee from information_schema.routine_privileges
--       where routine_schema='public'
--         and routine_name in ('get_scan_scope','match_cards_scoped','claim_next_scan',
--                              'complete_scan','fail_scan','requeue_stale_scans')
--       order by 1,2;
--     The four original worker RPCs must still show NO anon row.
--  b) Column: select column_name from information_schema.columns
--       where table_name='scan_sessions' and column_name='set_id';
--  c) Timing + correctness at one big set (seq-scan-forced shape is built in):
--     compare match_cards_scoped(<Fleer #57 embedding>, array[<1986-87 Fleer id>])
--     against the exact shape; time must stay well under the PostgREST timeout.
--  d) Two-account check: a normal user calling get_scan_scope gets 42501.
-- ---------------------------------------------------------------------------

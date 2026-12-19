-- CardVault — Dec 4, 2026: match_cards rewritten to use the HNSW index.
-- Found during the scan-worker lockdown: the old exact-scan shape
-- (row_number() OVER (ORDER BY embedding <=> p_embedding) over all rows) took
-- ~5.5s at 18,154 embedded rows and exceeded the PostgREST statement timeout
-- (57014), so NO live scan could finish. The HNSW-index shape below runs in
-- ~15.7ms at full 144-set scope; top-3 verified identical to the exact shape on
-- Fleer MJ #57, Hoops Jordan #5 and Charizard #4. The HNSW index is
-- idx_card_images_embedding_hnsw (vector_cosine_ops). Old definition saved at
-- worker/match_cards_before_fast.sql if it ever needs restoring.
-- Interface unchanged: same name, arguments, return columns and ordering.

CREATE OR REPLACE FUNCTION public.match_cards(p_embedding vector, p_set_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(card_id uuid, set_id uuid, card_number text, subject_name text, similarity double precision, margin double precision)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
  WITH top3 AS (
    SELECT
      c.id AS card_id,
      c.set_id AS set_id,
      c.card_number AS card_number,
      c.subject_name AS subject_name,
      (1 - (ci.embedding OPERATOR(extensions.<=>) p_embedding))::double precision AS sim
    FROM public.card_images ci
    JOIN public.cards c ON c.id = ci.card_id
    WHERE ci.embedding IS NOT NULL
      AND (p_set_ids IS NULL OR c.set_id = ANY (p_set_ids))
    ORDER BY ci.embedding OPERATOR(extensions.<=>) p_embedding
    LIMIT 3
  ),
  ranked AS (
    SELECT *, row_number() OVER (ORDER BY sim DESC) AS rn FROM top3
  ),
  top2 AS (
    SELECT max(sim) FILTER (WHERE rn = 1) AS s1, max(sim) FILTER (WHERE rn = 2) AS s2 FROM ranked
  )
  SELECT
    r.card_id,
    r.set_id,
    r.card_number,
    r.subject_name,
    r.sim,
    CASE WHEN t.s2 IS NULL THEN NULL ELSE t.s1 - t.s2 END
  FROM ranked r
  CROSS JOIN top2 t
  ORDER BY r.rn;
$function$

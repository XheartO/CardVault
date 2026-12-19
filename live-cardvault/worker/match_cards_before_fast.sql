-- match_cards BEFORE the Dec 4, 2026 speed fix (exact full-scan shape).
-- Saved before replacing with the HNSW-index shape (match_cards_fast body).
-- The old shape took ~5.5s at full 144-set scope and exceeded the PostgREST
-- statement timeout (57014), so no live scan could finish. Restore with:
--   psql / exec_sql.py < this file
-- (CREATE OR REPLACE preserves the existing EXECUTE grants.)
CREATE OR REPLACE FUNCTION public.match_cards(p_embedding vector, p_set_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(card_id uuid, set_id uuid, card_number text, subject_name text, similarity double precision, margin double precision)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
  WITH ranked AS (
    SELECT
      c.id AS card_id,
      c.set_id AS set_id,
      c.card_number AS card_number,
      c.subject_name AS subject_name,
      (1 - (ci.embedding OPERATOR(extensions.<=>) p_embedding))::double precision AS sim,
      row_number() OVER (ORDER BY ci.embedding OPERATOR(extensions.<=>) p_embedding) AS rn
    FROM public.card_images ci
    JOIN public.cards c ON c.id = ci.card_id
    WHERE ci.embedding IS NOT NULL
      AND (p_set_ids IS NULL OR c.set_id = ANY (p_set_ids))
  ),
  top2 AS (
    SELECT
      max(sim) FILTER (WHERE rn = 1) AS s1,
      max(sim) FILTER (WHERE rn = 2) AS s2
    FROM ranked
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
  WHERE r.rn <= 3
  ORDER BY r.rn;
$function$;

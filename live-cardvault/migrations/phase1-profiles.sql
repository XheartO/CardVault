-- CardVault Phase 1 — public profiles: collection visibility flag + public-collection RPC
-- Collections are PUBLIC BY DEFAULT (collection_public defaults to true);
-- an owner opts out by setting collection_public = false.
-- The RPC returns ONLY safe columns. purchase_price and notes are NEVER returned.

-- (a) Visibility flag on profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS collection_public boolean NOT NULL DEFAULT true;

-- (b) Public-collection RPC (SECURITY DEFINER so it can read across RLS;
--     the username is resolved to the owner id server-side, never from caller input)
CREATE OR REPLACE FUNCTION public.get_public_collection(p_username text)
RETURNS TABLE (
  collection_item_id uuid,
  card_id uuid,
  card_number text,
  subject_name text,
  card_name text,
  set_name text,
  category text,
  is_rookie boolean,
  variant_id uuid,
  quantity integer,
  grade_company text,
  grade text,
  certification_number text,
  condition text,
  created_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    ci.id            AS collection_item_id,
    ci.card_id       AS card_id,
    c.card_number    AS card_number,
    c.subject_name   AS subject_name,
    c.name           AS card_name,
    c.set_name       AS set_name,
    c.category       AS category,
    c.is_rookie      AS is_rookie,
    ci.variant_id    AS variant_id,
    ci.quantity      AS quantity,
    ci.grade_company AS grade_company,
    ci.grade         AS grade,
    ci.certification_number AS certification_number,
    ci.condition     AS condition,
    ci.created_at    AS created_at
  FROM public.collection_items ci
  JOIN public.cards c ON c.id = ci.card_id
  WHERE ci.user_id = (
    SELECT p.id
    FROM public.profiles p
    WHERE p.username = p_username
      AND p.collection_public IS TRUE
  )
  ORDER BY ci.created_at DESC;
$$;

-- Public profiles require sign-in by design, but the RPC is callable by any
-- signed-in user (and anon, for future use); the visibility flag is the gate.
GRANT EXECUTE ON FUNCTION public.get_public_collection(text) TO anon, authenticated;

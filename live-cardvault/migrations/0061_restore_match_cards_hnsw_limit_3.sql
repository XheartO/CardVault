-- 0061: restore the required HNSW candidate shape in match_cards.
-- Keep the exact_small and exemplar candidate limits unchanged.
-- This changes only the two HNSW scans from LIMIT 20 to LIMIT 3.

do $migration$
declare
  v_def text;
  v_old_a text := E'order by ci.embedding operator(extensions.<=>) p_embedding\n      limit 20';
  v_new_a text := E'order by ci.embedding operator(extensions.<=>) p_embedding\n      limit 3';
  v_old_b text := E'order by ci.embedding operator(extensions.<=>) p_embedding\n    limit 20';
  v_new_b text := E'order by ci.embedding operator(extensions.<=>) p_embedding\n    limit 3';
begin
  v_def := pg_get_functiondef('public.match_cards(extensions.vector,uuid[])'::regprocedure);
  if (length(v_def) - length(replace(v_def,
      'order by ci.embedding operator(extensions.<=>) p_embedding','')))
      / length('order by ci.embedding operator(extensions.<=>) p_embedding') <> 2 then
    raise exception 'Expected exactly two HNSW candidate scans in match_cards; aborting';
  end if;
  v_def := replace(v_def, v_old_a, v_new_a);
  v_def := replace(v_def, v_old_b, v_new_b);
  if position(v_old_a in v_def) > 0 or position(v_old_b in v_def) > 0 then
    raise exception 'Failed to replace both HNSW LIMIT 20 clauses; aborting';
  end if;
  execute v_def;
end
$migration$;

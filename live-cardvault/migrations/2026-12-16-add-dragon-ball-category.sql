-- Add the missing 14th IridesMint category.
-- Safe to apply more than once; does not overwrite an existing category.
insert into public.categories (slug, name, sport)
values ('dragon-ball', 'Dragon Ball', 'tcg')
on conflict (slug) do nothing;

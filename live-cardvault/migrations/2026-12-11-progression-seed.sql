-- CardVault progression: the final configuration (Travis / ChatGPT, Dec 11, 2026).
-- Apply AFTER 2026-12-11-progression.sql. Idempotent (upserts). This sets the
-- numbers only; nothing earns until public.activate_progression() is run.
-- Nothing here is invented: flair is NULL everywhere because none was specified,
-- all badge bonuses are 0 for this release, and rare-card / set-completion
-- rewards are deferred.

-- A. XP per event (daily_cap = max awards per local day)
insert into public.progression_rules (event_type, track, xp, daily_cap, enabled) values
  ('daily_check_in',  'daily',      10, 1, true),
  ('scan_identified', 'daily',       8, 3, true),
  ('card_added_new',  'collection', 10, 4, true)
on conflict (event_type) do update set track = excluded.track, xp = excluded.xp, daily_cap = excluded.daily_cap, enabled = excluded.enabled;

-- B. Streak milestones (Daily track; once per streak run, repeatable on a new run)
insert into public.progression_streak_milestones (days, xp) values
  (3, 15),
  (7, 30),
  (14, 60),
  (30, 125)
on conflict (days) do update set xp = excluded.xp;

-- C. Rank ladder (combined lifetime XP)
insert into public.progression_ranks (rank_no, name, min_xp) values
  (1, 'Card Cadet', 0),
  (2, 'Binder Builder', 200),
  (3, 'Pack Pioneer', 500),
  (4, 'Slab Specialist', 1000),
  (5, 'Rookie Royalty', 1800),
  (6, 'Grading Guardian', 2900),
  (7, 'Hobby Headliner', 4300),
  (8, 'Collection Champion', 6100),
  (9, 'Vault Vanguard', 8300),
  (10, 'Hobby Hall-of-Famer', 11000)
on conflict (rank_no) do update set name = excluded.name, min_xp = excluded.min_xp;

-- D. Badges (bonus XP 0 for this release)
insert into public.progression_achievements (code, name, description, kind, threshold, bonus_xp, track, sort) values
  ('first_find', 'First Find', 'Collect 1 distinct card', 'cards_collected', 1, 0, 'collection', 1),
  ('binder_beginnings', 'Binder Beginnings', 'Collect 10 distinct cards', 'cards_collected', 10, 0, 'collection', 2),
  ('binder_builder', 'Binder Builder', 'Collect 25 distinct cards', 'cards_collected', 25, 0, 'collection', 3),
  ('collection_climber', 'Collection Climber', 'Collect 50 distinct cards', 'cards_collected', 50, 0, 'collection', 4),
  ('collection_king', 'Collection King', 'Collect 100 distinct cards', 'cards_collected', 100, 0, 'collection', 5),
  ('card_connoisseur', 'Card Connoisseur', 'Collect 250 distinct cards', 'cards_collected', 250, 0, 'collection', 6),
  ('collection_legend', 'Collection Legend', 'Collect 500 distinct cards', 'cards_collected', 500, 0, 'collection', 7),
  ('first_scan', 'First Scan', 'Identify 1 distinct card', 'cards_identified', 1, 0, 'daily', 8),
  ('scan_scout', 'Scan Scout', 'Identify 10 distinct cards', 'cards_identified', 10, 0, 'daily', 9),
  ('scan_specialist', 'Scan Specialist', 'Identify 50 distinct cards', 'cards_identified', 50, 0, 'daily', 10),
  ('scan_savant', 'Scan Savant', 'Identify 100 distinct cards', 'cards_identified', 100, 0, 'daily', 11),
  ('scan_legend', 'Scan Legend', 'Identify 500 distinct cards', 'cards_identified', 500, 0, 'daily', 12),
  ('daily_devotee', 'Daily Devotee', 'Complete 1 check-in day', 'check_in_days', 1, 0, 'daily', 13),
  ('week_warrior', 'Week Warrior', 'Complete 7 check-in days', 'check_in_days', 7, 0, 'daily', 14),
  ('monthly_master', 'Monthly Master', 'Complete 30 check-in days', 'check_in_days', 30, 0, 'daily', 15),
  ('century_collector', 'Century Collector', 'Complete 100 check-in days', 'check_in_days', 100, 0, 'daily', 16),
  ('streak_starter', 'Streak Starter', 'Reach a 3-day longest streak', 'streak_days', 3, 0, 'daily', 17),
  ('streak_seeker', 'Streak Seeker', 'Reach a 7-day longest streak', 'streak_days', 7, 0, 'daily', 18),
  ('streak_slayer', 'Streak Slayer', 'Reach a 14-day longest streak', 'streak_days', 14, 0, 'daily', 19),
  ('streak_supreme', 'Streak Supreme', 'Reach a 30-day longest streak', 'streak_days', 30, 0, 'daily', 20),
  ('xp_rising', 'XP Rising', 'Reach 500 total XP', 'total_xp', 500, 0, 'daily', 21),
  ('xp_elite', 'XP Elite', 'Reach 2,500 total XP', 'total_xp', 2500, 0, 'daily', 22),
  ('xp_master', 'XP Master', 'Reach 5,000 total XP', 'total_xp', 5000, 0, 'daily', 23),
  ('xp_legend', 'XP Legend', 'Reach 11,000 total XP', 'total_xp', 11000, 0, 'daily', 24)
on conflict (code) do update set name = excluded.name, description = excluded.description, kind = excluded.kind,
  threshold = excluded.threshold, bonus_xp = excluded.bonus_xp, track = excluded.track, sort = excluded.sort;

-- E. Settings: default time zone America/Phoenix (already the column default).
--    Launch time is NOT set here; run  select public.activate_progression();  at go-live.

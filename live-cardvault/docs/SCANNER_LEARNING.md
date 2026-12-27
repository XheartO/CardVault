# Scanner learning loop (0040, Dec 27 2026)

Travis: "I want the scanner to improve with each scan." Now it does.

## How a scan tonight improves the next scan

1. **Capture** — every outcome is recorded via `record_scan_feedback`
   (0016 + 0040 enrichment): confirmed top-1, picked candidate (correction),
   manual lookup after a miss (hard example), rejected-none, abandoned
   result, saved-to-collection (single, bulk, front+back). Rows carry
   predicted card, confidence, top-3, category, OCR text, photo ref.
   Idempotent per session+action+card — double-taps never double-count.
   Client hooks are fire-and-forget; feedback failure never breaks scanning.
2. **Exemplar queue** — a confirmed/corrected outcome creates a
   `scan_exemplars` row (`pending_embedding`) for the chosen card.
3. **Embedding** — the scan worker drains the queue between scans (scans
   always first), embedding the deskewed base crop with the exact home
   model/preprocess (SigLIP ViT-B-16/webli, 768-dim, open_clip preprocess:
   resize-shortest 224 bicubic + center crop + CLIP norm). Photo SHA-256
   stored for exact dedupe. Worker downloads via storage policy
   `card_scans_select_worker` so expired signed URLs don't matter.
4. **Activation (anti-poisoning)** — an exemplar only affects matching when:
   - it is the founder's (@starboytravi/@xhearto), or
   - OCR agreed with the chosen card, or
   - a similar exemplar (cosine ≥ 0.90) for the same card exists from a
     different user (both activate), or
   - the founder approves it in Founder Admin.
   Only admitted, non-anonymous, email-confirmed, non-restricted members'
   exemplars can activate. A single uncorroborated correction stays
   `pending_review` — captured for training, not trusted yet.
   Cap: 20 active exemplars per card (oldest non-founder evicted).
5. **Matching** — `match_cards` unions active exemplars with catalog
   embeddings in all three scope branches (scoped / unscoped / mid).
   Best-per-card wins, so a repeat scan of the same physical card in the
   same condition/sleeve/slab matches its own exemplar near 1.0.
   Because match_cards is shared DB, activated exemplars improve
   production scans too; capture UI ships Preview-first.

Verified live Dec 27 2026: migration dry-run in transaction (rollback)
passed; applied live; 3 exemplars backfilled from prior feedback
(Piplup #42, LeBron #127, Jordan #57 — all Travis's), embedded by the
worker, activated (`founder`), and `match_cards(exemplar_embedding)`
returns each card top-1 at similarity 1.0000.

## Founder stats / moderation

Profile → Settings → Founder Admin → **Scanner learning**: scans done,
confirmed top-1, corrections, manual-after-fail, rejected, exemplars
active/pending, cards learned; pending exemplars listed with
Approve/Deactivate. RPCs: `founder_scanner_learning_stats()`,
`founder_exemplar_list(status, limit)`,
`founder_exemplar_set_status(id, active)` — all `founder_admin_actor()`
gated. No public stats.

## Kill switch / rollback

- Instant: `update public.scan_exemplars set status='deactivated' where status='active';`
  (matching falls back to catalog-only immediately).
- Full: re-apply `migrations/0036_match_cards_unscoped_fastpath.sql`, then
  `migrations/0040_scanner_learning_rollback.sql`, re-apply 0016's
  `record_scan_feedback`, and revert the worker (backup
  `worker/scan_worker.py.bak-pre0040-dec27`).

## Privacy

Privacy page states confirmed/corrected scan photos may be used to improve
the scanner; photos purge after 90 days (0017), the embedding fingerprint
may be retained. Exemplars are traceable to session+user and reversible
(status flag). Scan-only collection rules unchanged; ingest untouched.
Worker queue RPCs (`claim_next_exemplar`/`complete_exemplar`/
`fail_exemplar`) are `assert_scan_worker()`-gated; the four scan RPCs and
their grants were not touched — never re-grant them to anon.

## Layer 2 (0041, Dec 27 2026): negative learning + calibration

Travis approved "Build the next learning layer" (negative learning +
confidence calibration, the top two from the Dec 27 brainstorm).

### Negative learning

A correction (chosen != predicted top-1, via pick/manual/save) or a
rejected_none with a prediction stores a **negative exemplar**: same
photo, same worker embedding queue, `polarity='negative'`,
`card_id` = rejected card, `chosen_card_id` = what it actually was.
In `match_cards` (all branches, and `match_cards_scoped` now delegates
to `match_cards` instead of bypassing exemplars), a candidate whose card
has an active negative exemplar with cosine > 0.90 to the query photo
is penalized by up to **0.08** (scaled by closeness). Bounded, never
hard-deletes a candidate; worker OCR name+number boost (0.12-0.14)
outweighs the max penalty, so strong OCR support restores a demoted
card in rerank. Activation mirrors positives: founder immediate,
OCR-disagree, corroboration by a different user (cosine >= 0.90, same
rejected card), or founder approval; cap 20 active negatives per card;
reversible status flag; pending negatives show in Founder Admin as
"Pending negative: NOT #… (actually #…)".

Dry-run proof (transaction, rolled back): Piplup exemplar match top-1
Piplup #42 sim 1.0000 unchanged; synthetic negative for top-2 Froakie
#20 (0.7065) dropped Froakie out of the top-3 (0.7065 - 0.08 penalty).

Kill switch: `update public.scan_exemplars set status='deactivated'
where status='active' and polarity='negative';`

### Confidence calibration

Labeled outcomes (one per session; correction/rejection beats save;
pre-0040 feedback backfilled from its session) feed `scan_calibration`:
per-category + `__global__` samples, correct, reliability buckets
(<0.70, 0.70-0.78, 0.78-0.85, 0.85-0.90, 0.90-0.95, >=0.95), and an
auto-accept threshold = lowest threshold in [0.82, 0.97] whose labeled
precision at/above it is >= 98% on >= 15 samples; requires >= 30 labeled
samples for the category (else global, else default 0.85 unchanged).
Floor 0.82 (never loosen below), ceiling 0.95 (if no threshold reaches
98%, tighten to 0.95 rather than auto-accept wrong cards). Refreshed on
feedback insert throttled to 10 min + Founder Admin "Refresh
calibration". Worker reads `get_scan_calibration()` (authenticated,
cached 10 min, failure -> default) and applies the category threshold
in `decide_auto_accept`; OCR-agree exception (0.78 + name+number)
unchanged. `match_cards` now returns `category`. Founder Admin Scanner
learning shows negatives active/pending and per-category calibration
rows with buckets.

At ship time real labeled data is tiny (global 4 labeled / 1 correct;
basketball 3/0; pokemon 1/1), so all thresholds are null and the 0.85
default applies everywhere until 30 labels accumulate per category.
That is the honest state: the mechanism is live, the data is coming.

Rollback: `migrations/0041_scanner_learning_layer2_rollback.sql`
(worker backup `worker/scan_worker.py.bak-pre0041-dec27`).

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

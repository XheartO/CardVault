# Claude Dec 24, 2026 return — integration notes

Claude reviewed branch `iridesmint/lb0-everything` @ 62a2fb5, before the
server subscription waitlist (0033), profile cover (0034), founder second
account (0035), scanner fast-path (0036), Facebook profile revert, and
user lookup. Reconciled as follows.

## Stale findings, not applied as written
- B2 "waitlist does not exist": stale. Migration 0033 server waitlist is
  live; the patch's local-only downgrade was NOT applied. Notify copy stays.
- Claude's SQL draft number 0033: taken. Security fixes are migration 0037.
- M1 manual-listing collusion: manual listings KEPT (Travis decision
  pending). Only fake listing photo paths are blocked (M5).
- M12 repo public / M13 domain unpaid: Travis spend/visibility decisions,
  untouched. Support address unchanged.
- M9 CardSight set-token matching: not tightened without real samples
  (all-tokens could zero out legitimate matches). Comment left in Edge fn.
- Verified-price definition: proposal only, Travis decision pending.
  Note ~185k courtyard.io rows have no sale type; confirm before counting.
- Migration ledger rebuild: plan recorded in Claude return; not executed.

## Applied (migration 0037, shared DB — see file header for prod impact)
- B1: client `submit_price_lookup` inserts 0 rows; browser price writes
  disabled. Preview client polls the server price worker (structured
  sources) or CardSight Edge Function. Production old client refresh
  stops saving new structured prices until promoted; stored prices fine.
- M7: price jobs invite-only while `invite_only` is on; anonymous blocked;
  CardSight Edge checks admission before quota and fails closed on
  counter errors.
- M8: stale queued/running price jobs (>10 min) reaped; one-time reap.
- M2: collection variant immutable; graded edits need company+grade+cert.
- M3: scan-session FK SET NULL allowed when scan row is gone.
- M5: listing photo must exist in `listing-photos` storage.
- Worker completion drops future-dated (>1d) and id-less observations.
- `beta_invite_hash` execute revoked; TRUNCATE/TRIGGER/REFERENCES revoked
  from anon/authenticated on public tables.
- M10: YGOPRODeck rarity-exact (client parser + worker parser);
  ambiguous printings refuse pricing.
- M11: subscription CSV/alerts/priority marked planned.
- Minor: `getLatestPrice` exact variant only, future rows ignored.
- Worker: structured-only (CardSight only via quota-counted Edge fn);
  fixed undefined-variable returns in three parsers.

## Still open
- M4 re-scan copies / photo hash, M6 deal timeouts, M9 samples,
  verified definition, ledger rebuild, repo private, domain,
  leaked-password protection (Pro), scan-card legacy Edge fn removal,
  listing-photos public bucket review.

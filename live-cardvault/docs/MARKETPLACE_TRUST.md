# Marketplace Trust — gap audit + spec (Dec 23, 2026)

## Exists today (0028 + Preview UI)
Invite-beta members only; RPC-only writes; 1–8 seller photos; exact variant/
raw/grade/cert; offers/counter; deal lifecycle with dispute open (reason,
after payment confirmed); report listing (free-text reason, one open report
per reporter+listing); block seller (severs follows, blocks deals); ratings
after completed deals; duplicate live listing per collection item/cert blocked;
listing source recorded (`collection`/`scan`/`manual`) and now shown on detail
(scan-verified vs manual-lookup not scan-verified).

## Gaps → spec (build order)
1. **Seller verification levels** (display only until payments):
   L0 member (claimed+admitted) · L1 scan-verified seller (≥1 scan/collection
   listing) · L2 rated seller (≥5 completed, ≥4.5★) · L3 identity/payment
   verified (only with payment provider + counsel; never fake the badge).
2. **Duplicate-photo detection**: SHA-256 exact-hash on upload (server column +
   cross-seller match → moderation queue, not auto-ban); perceptual hash later.
   Needs migration + storage trigger/RPC — not in this Preview slice.
3. **Dispute lifecycle**: open → evidence window (both sides upload photos/
   tracking) → admin decision → appeal (one, new evidence only) → closed.
   Today: open + reason only; no resolution path — required before real money.
4. **Moderation queue + admin audit log**: reports/disputes/restrictions with
   actor, action, reason, timestamp; founder-only RPCs; appeals recorded.
5. **Seller restrictions**: listing pause, offer ban, full marketplace ban —
   graduated, time-boxed, appealable; blocks already user-level.
6. **Manual listings**: keep (Travis/ChatGPT), require genuine front/back
   seller photos + accurate variant/condition; never bypass scan-only
   collection; labelled not scan-verified (done Dec 23).
7. **Payments/fees** (research only): Stripe Connect candidate; proposed
   commission Free 8% / Pro 6% / Dealer 4% — Travis ◆ + counsel (INFORM Act,
   1099-K, marketplace-facilitator sales tax, refunds/chargebacks) before any
   activation. No fees exist today; UI/legal copy must keep saying so.

## Jan 1, 2027 safety slice (0052, Preview)
Manual listings: front+back photos required, one live manual listing per
seller/exact card-variant-grade-condition, distinct photo files, manual
deals do not mint collection items (buyer scans on arrival — scan-only
integrity), repeat same-pair reviews within 30d excluded from aggregates.
Catalog-photo fallback is rights-tier gated server-side
(`rights_display_allowed(..., 'beta')`, T4 never returned) and client-side
(unknown legacy payloads never render). Blocked pairs cannot accept/counter
offers. Offer expiry notifies both sides; expired offers show no actions.
Reports require a category, 20/day cap. Still no fees/payment.

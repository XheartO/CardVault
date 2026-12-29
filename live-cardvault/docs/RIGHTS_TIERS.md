# Image rights tiers T0–T4 (migration 0046, Dec 29, 2026)

Spec: `RIGHTS-PROGRAM-dec29.md` §2 (workspace). Not legal advice;
nothing here is clearance. Counsel decides public/paid posture.

## Monetization rule (Travis, approved Dec 29, 2026)

**Identification, catalog images, and prices are free forever.**
Paid plans charge only for services around cards (seller tools,
alerts, marketplace services, analytics, exports, support). No
paywall may gate identification/images/prices. Paid surfaces also
auto-exclude Magic / Lorcana / Flesh and Blood / Pokémon / Star
Wars Unlimited catalog images (T1 published-permission conditions
forbid charging for access; Pokémon/SWU stay out until holder
permission). Recorded in `rights_monetization_policy` (DB),
`src/rights.js` (`MONETIZATION_RULE`), plan copy, and `/copyright`.

## Tiers

| Tier | Meaning | Display |
|---|---|---|
| T0 | Owned / user-uploaded under ToS grant | Public OK |
| T1 | Licensed / published permission, condition-tagged (Magic WotC Fan Content, Lorcana Ravensburger Community Code, FaB LSS terms — free access + exact notices) | Public only while conditions hold; drops out of paid surfaces automatically |
| T2 | Identification thumbnail ≤300px (risk-managed, not cleared) | None assigned until counsel blesses size/context |
| T3 | Unknown/unverified | Beta/internal only |
| T4 | Quarantine: SAMPLE-watermarked, listing-derived (COMC/eBay/PWCC/auction/PSA-label), complaints | Hidden everywhere except internal QA |

## Surfaces

- **Public / share / marketing:** T0/T1 with `display_scope=public` only.
- **Beta (invite-only):** T0–T3; T4 placeholder tile ("Image unavailable").
- **Paid:** T0/T1 public-scope, minus the five excluded categories.
- **Internal:** all tiers (Founder QA / embedding; embeddings never sold/exported).

Enforced server-side by `rights_display_allowed(...)` and mirrored
in the client (`src/rights.js`, gated in `src/supabase.js` image
getters, so Browse/Explore/Spotlight/CardDetail/Scan/Collection/
Profile all inherit it; share cards re-check the `share` surface).

## Kill-switch

Founder Admin → Image rights: one action hides a whole category or
source slice (`rights_kill_switches`, audit-logged via
`founder_rights_set_kill_switch`). Takedown SLA: acknowledge 2
business days, hide disputed asset/slice within 24h of credible
notice.

## Backfill (0046)

`source_name` normalized from raw `source` strings; T4 where
listing/SAMPLE patterns match or One Piece front (SAMPLE queue Q1);
T1 for Magic/Lorcana/FaB; T3 for everything else. Shared canonical
backs tagged `shared-back`. `checksum`/`max_display_px` stay null
until asset census / counsel T2 decision. Rollback:
`migrations/0046_rights_tiers_rollback.sql` (dry-run verified).

## Known limits

- Storage bucket URLs are still directly reachable; gating controls
  app rendering, not direct-link access. Closing that needs signed
  URLs / bucket policy work with counsel + production promotion.
- Marketplace `catalog_photo` fallback still serves the catalog path
  from the listing RPC without a tier check.
- Unlabeled sports images (no listing marker in `source`) remain T3
  beta-only, not public.

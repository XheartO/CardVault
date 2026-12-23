# Price source routing (Dec 23, 2026, from Grok brief)

CardSight free tier is the hard constraint: **750 calls/month, 4 req/s**,
counter live, lookup pauses at 675 (migration 0030, Edge Function v6).
Paid tiers verified Dec 23, 2026: Pro $14.95/mo (5,000 calls, overage
$0.0030), Premium $74.95/mo (30,000, $0.0024), Ultra $199.95/mo
(100,000, $0.00195). No paid tier without Travis's explicit approval.

## Routing priority

Spend CardSight calls where hit rate × scan volume is highest:

1. **Sports (basketball/football/baseball/hockey/soccer)** — CardSight's
   strength; exact parallel + grade ladder needs sold data no free
   structured source provides.
2. **Pokémon / Magic** — only when the no-key structured source
   (TCGdex / Scryfall) misses or is stale; never burn quota duplicating
   a fresh exact-ID price.
3. **One Piece** — CardSight covers it, but quota-expensive; stored
   observations first, lookup on scan demand only.

## Weak TCG categories: honest pending

Flesh and Blood, Digimon, Star Wars Unlimited, Dragon Ball (Masters /
Fusion World / Historical), Yu-Gi-Oh! beyond YGOPRODeck coverage, and
Lorcana beyond Lorcast: **no licensed structured sold source is wired.**
Until Travis approves a source (candidate leads from Grok — TCG Price
Lookup, Flipzi, tcgapi.dev, TCGGraph — all unverified for coverage,
exact-variant/grade support, and licensing):

- Show stored observations with source + freshness, or **Price pending**.
- Never borrow a price across variants, finishes, grades, or categories.
- Never present an ask/estimate as a completed sale.
- No eBay/Google scraping as a production dependency (existing rule).
- Dragon Ball sold comps are sparse; expect pending more often — that is
  honest, not a bug.

## Quota guardrails (existing, restated)

- Scan-triggered only; 12h completed-job cache dedupes repeat scans.
- Exact-match validation server-side; reprint/parallel/graded traps
  rejected by title filters.
- Pause at 675/750; founder meter in Profile.
- Bulk catalog pricing refreshes must not consume the scan quota —
  structured no-key sources and stored observations carry bulk.

## Decision pending (Travis)

Paid data spend (CardSight Pro $14.95/mo) and/or free-tier signups for
weak-TCG price APIs — only after beta scan volume shows the free 750
actually binds, and only on his word.

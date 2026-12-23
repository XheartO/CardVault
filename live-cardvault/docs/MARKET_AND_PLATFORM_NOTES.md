# Market & platform notes (Dec 23, 2026, from Grok brief)

Design/research only. Nothing here authorizes live money, shipping
labels, cert API calls, ads, or app-store submission — paid plans,
marketplace fees, ads, and store launch stay NO-GO until Travis +
licensing/counsel.

## Competitor positioning (verified Dec 23, 2026)

| App | Free | Paid | Seller cost |
|---|---|---|---|
| CollX | <500 collection | Pro $11.99 web / $9.99 App Store; Gold $29.99 / $24.99 | 10% item price; Pro 10%→5% over $2,500; Gold 8%→3%; $2 withdrawal (free Gold) |
| Ludex | Unlimited scans, 60 saved | $4.99 / $9.99 / $24.99 | No own marketplace; eBay fees |
| Card Ladder | Browse | Pro ~$19.99/mo | Price guide, no marketplace |
| Collectr | Capped scans | PRO $7.99/mo | Portfolio tracker, no marketplace |
| **IridesMint** | Beta free, invite-only | Draft Pro $7.99 / Dealer $19.99 (unapproved) | No payments/fees yet; proposal 8%/6%/4% |

Win on: scan-only collection (anti-fraud), exact variant + Raw→PSA 10
grade ladder, honest Price pending with named sources/freshness,
transparent sold-vs-ask labeling, and support that answers. CollX's
10% fee, Scan+ metering, free collection cap, and dispute/support
complaints are the opening. Never claim accuracy/prices we haven't
measured (280-case matrix + Piplup re-scan still gate scanner claims).

## Cert verification (design)

- PSA has a public developer cert-lookup API (free registration,
  rate-limited); BGS/CGC/SGC are web-lookup or partner-only; GemRate
  aggregates multi-grader cert/pop for a fee. Unverified in detail.
- Use: verify user-entered cert on graded scan-add (today: cert required,
  not verified). Cache results; mismatch = flag, never auto-accuse.
- No signup/key/spend without Travis.

## Shipping labels (design)

- Candidates: Pirate Ship (no software fee), EasyPost (free tier then
  per-label), Shippo, ShipStation. Postage dominates cost.
- Flow design before integration: address capture/privacy, weight/dims,
  insurance threshold for slabs, tracking write-back to deal lifecycle,
  label-void/refund path. No integration until payments + counsel.

## Payments (design)

- Stripe Connect is the research frontrunner (ChatGPT + Grok agree);
  platform-fee model, manual-payout holds approximate escrow but are
  **not** legal escrow. Alternatives: Adyen, Mangopay, Finix.
- Before any live money: counsel on money transmission, INFORM Act,
  1099-K, marketplace-facilitator sales tax, refunds/chargebacks,
  seller identity/tax docs. Fee tiers are Travis's decision
  (proposal Free 8% / Pro 6% / Dealer 4% vs CollX 10/10-5/8-3).

## App-store review pitfalls (design)

- Apple: UGC moderation + report/block (1.2), no hidden features,
  external-payment-link rules, accurate metadata/screenshots, account
  deletion, card-image IP rights. Google: similar + developer
  verification.
- Keep invite-only beta until counsel clears paid features; document
  marketplace/scan flows in review notes; never incentivize ratings.
- Native blockers unchanged: Android SDK/CI, Mac/Xcode, Apple $99/yr +
  Google Play $25 are Travis's spend decisions.

## Worker hosting note

Oracle Always Free A1 is now 2 OCPU / 12 GB (halved June 2026), Phoenix
capacity still failing Dec 22–23, idle instances reclaimable after
~7 days low use. Contabo Cloud VPS 4 (4 vCPU / 8 GB / 100 GB SSD) is
$6.93/mo on a 24-month EU term or $7.70/mo monthly (+setup, US
surcharge) after its Dec 8, 2026 price rise — paid fallback only on
Travis's word; no purchase made.

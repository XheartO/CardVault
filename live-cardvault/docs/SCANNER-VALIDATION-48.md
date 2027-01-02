# IridesMint Android Scanner Smoke Test: 48 Attempts

**Purpose:** first physical-device gate before the full 280-attempt matrix. This is a test protocol, not a result or certification.

## Setup
- Use the current Vercel Preview build on the actual Android device.
- Use 4 distinct physical cards from each category: Pokémon, Basketball, Hockey.
- Record each card's exact set, card number, variant/parallel, and expected front/back.
- Use the same 12 cards across all four capture conditions.
- Do not use screenshots, web images, or synthetic test cards.
- Do not promote to production based on this smoke test alone.

## Capture conditions
1. Clean front: card flat, clear lighting, no glare.
2. Sleeved / mild glare: card in sleeve, ordinary reflections.
3. Angled indoor light: moderate angle under normal indoor lighting.
4. Front + back association: capture both sides and verify the app associates them with the same card.

## Results sheet

| # | Category | Physical card | Condition | Expected set / number | Predicted set / number | Exact match? | Variant correct? | Front/back linked? | Price source verified? | Latency (ms) | Notes |
|---:|---|---|---|---|---|---|---|---|---|---:|---|
| 01 | Pokemon | Card 1 | Clean front |  |  |  |  |  |  |  |  |
| 02 | Pokemon | Card 1 | Sleeved / mild glare |  |  |  |  |  |  |  |  |
| 03 | Pokemon | Card 1 | Angled indoor light |  |  |  |  |  |  |  |  |
| 04 | Pokemon | Card 1 | Front + back association |  |  |  |  |  |  |  |  |
| 05 | Pokemon | Card 2 | Clean front |  |  |  |  |  |  |  |  |
| 06 | Pokemon | Card 2 | Sleeved / mild glare |  |  |  |  |  |  |  |  |
| 07 | Pokemon | Card 2 | Angled indoor light |  |  |  |  |  |  |  |  |
| 08 | Pokemon | Card 2 | Front + back association |  |  |  |  |  |  |  |  |
| 09 | Pokemon | Card 3 | Clean front |  |  |  |  |  |  |  |  |
| 10 | Pokemon | Card 3 | Sleeved / mild glare |  |  |  |  |  |  |  |  |
| 11 | Pokemon | Card 3 | Angled indoor light |  |  |  |  |  |  |  |  |
| 12 | Pokemon | Card 3 | Front + back association |  |  |  |  |  |  |  |  |
| 13 | Pokemon | Card 4 | Clean front |  |  |  |  |  |  |  |  |
| 14 | Pokemon | Card 4 | Sleeved / mild glare |  |  |  |  |  |  |  |  |
| 15 | Pokemon | Card 4 | Angled indoor light |  |  |  |  |  |  |  |  |
| 16 | Pokemon | Card 4 | Front + back association |  |  |  |  |  |  |  |  |
| 17 | Basketball | Card 1 | Clean front |  |  |  |  |  |  |  |  |
| 18 | Basketball | Card 1 | Sleeved / mild glare |  |  |  |  |  |  |  |  |
| 19 | Basketball | Card 1 | Angled indoor light |  |  |  |  |  |  |  |  |
| 20 | Basketball | Card 1 | Front + back association |  |  |  |  |  |  |  |  |
| 21 | Basketball | Card 2 | Clean front |  |  |  |  |  |  |  |  |
| 22 | Basketball | Card 2 | Sleeved / mild glare |  |  |  |  |  |  |  |  |
| 23 | Basketball | Card 2 | Angled indoor light |  |  |  |  |  |  |  |  |
| 24 | Basketball | Card 2 | Front + back association |  |  |  |  |  |  |  |  |
| 25 | Basketball | Card 3 | Clean front |  |  |  |  |  |  |  |  |
| 26 | Basketball | Card 3 | Sleeved / mild glare |  |  |  |  |  |  |  |  |
| 27 | Basketball | Card 3 | Angled indoor light |  |  |  |  |  |  |  |  |
| 28 | Basketball | Card 3 | Front + back association |  |  |  |  |  |  |  |  |
| 29 | Basketball | Card 4 | Clean front |  |  |  |  |  |  |  |  |
| 30 | Basketball | Card 4 | Sleeved / mild glare |  |  |  |  |  |  |  |  |
| 31 | Basketball | Card 4 | Angled indoor light |  |  |  |  |  |  |  |  |
| 32 | Basketball | Card 4 | Front + back association |  |  |  |  |  |  |  |  |
| 33 | Hockey | Card 1 | Clean front |  |  |  |  |  |  |  |  |
| 34 | Hockey | Card 1 | Sleeved / mild glare |  |  |  |  |  |  |  |  |
| 35 | Hockey | Card 1 | Angled indoor light |  |  |  |  |  |  |  |  |
| 36 | Hockey | Card 1 | Front + back association |  |  |  |  |  |  |  |  |
| 37 | Hockey | Card 2 | Clean front |  |  |  |  |  |  |  |  |
| 38 | Hockey | Card 2 | Sleeved / mild glare |  |  |  |  |  |  |  |  |
| 39 | Hockey | Card 2 | Angled indoor light |  |  |  |  |  |  |  |  |
| 40 | Hockey | Card 2 | Front + back association |  |  |  |  |  |  |  |  |
| 41 | Hockey | Card 3 | Clean front |  |  |  |  |  |  |  |  |
| 42 | Hockey | Card 3 | Sleeved / mild glare |  |  |  |  |  |  |  |  |
| 43 | Hockey | Card 3 | Angled indoor light |  |  |  |  |  |  |  |  |
| 44 | Hockey | Card 3 | Front + back association |  |  |  |  |  |  |  |  |
| 45 | Hockey | Card 4 | Clean front |  |  |  |  |  |  |  |  |
| 46 | Hockey | Card 4 | Sleeved / mild glare |  |  |  |  |  |  |  |  |
| 47 | Hockey | Card 4 | Angled indoor light |  |  |  |  |  |  |  |  |
| 48 | Hockey | Card 4 | Front + back association |  |  |  |  |  |  |  |  |

## Scoring
Record exact matches separately from near matches. A correct player/character with the wrong set, number, parallel, or variant is **not** an exact match.

Track:
- Exact identification accuracy = exact matches / 48.
- False positives, especially cross-category matches.
- Variant/parallel errors.
- Front/back association errors.
- Price-source accuracy, including source and observation date.
- Median and 95th-percentile scan latency.
- Failed scans and retakes.

## Recommended smoke-test gate
- At least 90% exact identification accuracy.
- Zero cross-category false positives.
- Zero silent variant substitutions.
- Every displayed price has a traceable source and observation date.
- Every front/back pair remains attached to the correct card.

Any miss should be recorded, not quietly retried away. A retake can be logged as a second attempt, but the original result stays in the score.

## Release boundary
A pass here only earns the full 280-attempt validation. It does not establish rights clearance, licensing, marketplace readiness, or production readiness.

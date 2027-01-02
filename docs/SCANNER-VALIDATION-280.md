# IridesMint scanner validation matrix: 280 attempts

**Purpose:** measure real-device identification reliability before widening category claims. This is a test plan, not a report of completed tests. Every result must be captured from a physical card on the intended Android build.

## Allocation

| Test group | Allocation | Attempts |
|---|---:|---:|
| Core category coverage | 16 categories × 4 physical cards × 4 capture conditions | 256 |
| Cross-category confusion cases | 8 parallel/variant lookalikes + 4 similar card numbers + 4 near-duplicate sets/years + 4 unsupported/unrecognized cards + 4 back/side ambiguity cases | 24 |
| **Total** | | **280** |

## Category allocation

Every category receives four distinct physical cards. Use different sets where possible, and include at least one card with a known variation/parallel when that category has them.

1. Baseball
2. Basketball
3. DBS Masters
4. Digimon
5. Disney Lorcana
6. Dragon Ball Fusion World
7. Flesh and Blood
8. Football
9. Historical DBZ CCG
10. Hockey
11. Magic: The Gathering
12. One Piece
13. Pokémon
14. Soccer
15. Star Wars
16. Yu-Gi-Oh!

One Piece SAMPLE-watermarked material is not a valid test card. Replace it with a genuine, documented sample before running its four-card group. Do not count the placeholder as a pass.

## Four capture conditions per physical card

| Condition | Procedure | What it tests |
|---|---|---|
| A · Clean front | Front centered, even light, no glare | Baseline identification |
| B · Sleeve / glare | Card in a normal sleeve; mild realistic reflection | Robustness to reflections |
| C · Angle / light | Slight perspective angle and ordinary indoor light | Camera framing and image normalization |
| D · Back / two-side | Use Front+Back mode and capture the back after the front | Side association and front/back consistency |

Do not deliberately damage cards or use extreme conditions that a normal collector would not encounter. Record actual conditions rather than trying to force a pass.

## The 24 cross-category confusion attempts

- 8 parallel / variant lookalikes: include visually similar finishes, borders, or image variants.
- 4 similar card numbers: same printed number across different sets or categories.
- 4 near-duplicate sets / years: same subject or design family with close release years.
- 4 unsupported / unrecognized cards: the correct outcome is an honest no-confident-match, not a forced guess.
- 4 back / side ambiguity cases: back-first, rotated, or incorrect side selection where supported by the UI.

## Required record for every attempt

- Case ID (001–280)
- Date and app build / commit
- Category
- Card name, set, card number and variant
- Expected catalog card ID
- Capture condition
- Front-only or Front+Back
- Top candidate and confidence
- Correct / wrong / no confident match
- Was auto-accept correct?
- OCR result and whether it corroborated the match
- Price status: verified source / no verified price / not available
- Time from capture to result
- Notes and optional screenshot

## Pass / fail rules

**Pass**
- Correct card, set and number; correct variant when the catalog contains a distinct variant.
- Or, for intentionally unsupported/unrecognized samples, a clear no-confident-match result.
- No invented or mismatched market price.
- Front/back evidence stays attached to the same card.

**Fail**
- Wrong card auto-accepted.
- Wrong set or variant presented as certain.
- An unsupported sample forced into a confident result.
- A stale, unrelated or unverified price presented as a verified market value.
- Front and back attached to different catalog cards.

A low-confidence candidate that is clearly labeled as a possible match is not automatically a failure; record whether the user can correct it safely.

## Reporting

Report results by category and overall:
- attempts
- correct / wrong / no confident match
- auto-accept precision
- false-positive rate
- front/back association errors
- price-source coverage and false-price count
- median and 95th-percentile scan latency

Do not pool all categories into one success percentage if one category is materially weaker. A category earns broader claims only on its own evidence and after its image-rights gate is independently cleared.

## Device handoff

This matrix requires physical cards, the intended Android phone, camera permission and the Preview build. A Vercel READY status or source-pattern unit test does not complete it. Record the exact Preview commit used; do not promote it to production as part of this test.

# CardVault catalog gap snapshot

Read-only snapshot from the live CardVault database, 2026-12-03. This is a
coverage audit, not a licence clearance or data-quality certification.

| Category | Sets | Cards | Cards with front image | Missing front image | Cards with price rows |
|---|---:|---:|---:|---:|---:|
| Baseball | 2 | 731 | 0 | 731 | 0 |
| Basketball | 49 | 11,899 | 10,425 | 1,474 | 2,634 |
| Digimon | 4 | 163 | 0 | 163 | 0 |
| Disney Lorcana | 2 | 408 | 204 | 204 | 204 |
| Flesh and Blood | 4 | 938 | 0 | 938 | 0 |
| Football | 8 | 1,046 | 0 | 1,046 | 0 |
| Hockey | 2 | 501 | 0 | 501 | 105 |
| Magic: The Gathering | 1 | 295 | 0 | 295 | 0 |
| One Piece | 2 | 242 | 0 | 242 | 242 |
| Pokémon | 3 | 228 | 118 | 110 | 0 |
| Soccer | 2 | 199 | 0 | 199 | 21 |
| Yu-Gi-Oh! | 1 | 126 | 0 | 126 | 126 |
| **Total** | **80** | **16,776** | **10,747** | **6,029** | **3,332** |

## What this means

- The largest image gaps are entire categories: Baseball, Digimon, Flesh and
  Blood, Football, Hockey, Magic, One Piece, Soccer, and Yu-Gi-Oh! have no
  front images in this snapshot. Pokémon and Lorcana are partial.
- Price rows exist in only six categories in this snapshot. The presence of
  rows does not mean the prices are verified, representative, or cleared for
  commercial display.
- All current image records remain unverified pending rights review. Do not
  bulk-promote the existing image set to production-cleared.
- The variants tables remain empty. Populate only from reliable checklist
  sources, with the base card retained as the canonical parent.
- Counts may change as the catalog changes. Re-run the read-only audit before
  every import batch.

## Immediate order of work

1. Fill metadata and variant coverage from reliable checklists, without
   manufacturing missing cards or parallels.
2. Add user-contributed image intake with explicit rights grant, moderation,
   takedown path, and private staging before any public display.
3. Enable pricing only from sources with documented commercial display and
   retention rights; keep sale type, grade, currency, and provenance distinct.
4. Reconcile the legacy images and price rows; leave unknown rights and
   unverified values clearly labelled.

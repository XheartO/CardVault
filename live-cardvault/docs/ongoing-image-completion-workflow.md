# Ongoing CardVault image completion workflow

Status: prepared on the isolated catalog-quality branch. This is an operating procedure plus a read-only backlog query; it does not change production.

## Goal

Every new card added by Muse must enter the same image-coverage process as existing cards. The backlog is derived from the live `cards` and `card_images` tables, so it naturally includes newly imported cards without maintaining a separate hand-edited list.

## Repeat after every catalog batch

1. Muse completes a card/set import.
2. Run `scripts/catalog-image-backlog.sql` against the CardVault Supabase project.
3. Review the three outputs separately:
   - category coverage: total cards, no front image, image pending rights review, rights-cleared front image;
   - cards with no front-image record: acquisition queue;
   - cards with image records but no approved front image: provenance/rights review queue.
4. Acquire images only from:
   - CardVault user submissions with explicit rights confirmation and explicit permission for CardVault to display/reuse the image;
   - a provider/publisher/photographer whose written licence expressly permits the intended commercial display and storage;
   - verified public-domain material.
5. Match each image to the exact card and printing, capture front/back side, source, licence, attribution/evidence URL, and duplicate hash.
6. Keep new images unapproved until the evidence is reviewed. Never change an image to an approved status just because it downloaded, matched visually, or has an embedding.
7. Generate scanner embeddings only after the image is accepted for use.
8. Re-run the backlog query and record inserted, reviewed, approved, rejected, and still-missing totals.

## Hard rules

- Do not scrape Google Images, eBay, marketplaces, CollX, Scryfall, TCGplayer, or other catalog apps to populate CardVault's permanent image store.
- An image URL being public, an API returning an image URL, or an image matching a card does not establish image rights.
- Do not reuse an image from another user's private scan unless that user explicitly granted reuse rights.
- Do not mark existing legacy image rows as approved without evidence. The current legacy rows were previously audited as unverified.
- Never substitute a generic image of a different card. If a card has no permitted image, use the app's neutral card placeholder.
- Keep base cards and variants distinct. An image of a parallel/foil printing must be attached to the exact variant when that variant is represented in the schema.

## What is and is not automated

Automated by the SQL backlog:
- Newly added cards appear automatically on the next run if they have no front image.
- Existing cards with only unverified/pending images stay in the rights-review queue.
- Cards with a rights-cleared front image leave the missing-approved-image queue.

Not automated yet:
- Downloading or mirroring artwork.
- Determining whether a source grants commercial image rights.
- User consent collection, moderation, takedown handling, or reviewer approval.
- Image upload, storage, or embedding generation.

Those steps require a reviewed intake flow and a source with documented permissions. This branch intentionally does not change production schema, storage policies, or live data.

## Priority

Work oldest/most valuable catalog coverage in manageable batches, but prioritize categories with zero approved front-image coverage before polishing already well-covered categories. Within a category, work set-by-set and track exact card IDs to avoid duplicates.

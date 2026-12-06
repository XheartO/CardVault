# Catalog import manifests

CardVault's catalog import validator is intentionally **offline and dry-run only**.
It does not connect to Supabase, fetch provider data, upload images, or write rows.
A passing manifest is not proof that a provider's terms permit use; a human must
review the rights evidence and approve any later import.

## Run

```bash
python scripts/validate_catalog_import.py images path/to/images.csv
python scripts/validate_catalog_import.py prices path/to/prices.csv
python scripts/validate_catalog_import.py variants path/to/variants.csv
python scripts/validate_catalog_import.py parallels path/to/parallels.csv
```

The program writes normalized JSON Lines to stdout only if every row passes.
Validation errors go to stderr and reject the entire file. No partial import.

## Images CSV

Required columns: `card_id,side,storage_path,source_type`.

Additional rights columns:

- User-submitted: `contributor_user_id,rights_confirmed,reuse_consent`.
  Both confirmations must be true. Consent is a proposed licence grant for
  CardVault's stated use, not a substitute for reviewing the actual UI consent
  language and applicable law.
- Licensed, permission-granted, or public-domain: `license,rights_evidence_url`.
  The evidence URL must be HTTPS. The licence/evidence must be checked by a
  human before approval.
- Optional: `attribution_url`.

Every image is normalized to `license_status=pending_review`. The validator
never promotes an image to licensed or production-cleared status. Existing
unverified catalogue images must not be bulk-upgraded.

## Prices CSV

Required columns: `card_id,source,source_record_id,sale_price,currency,observed_at,sale_type`.

Optional: `variant_id,source_url,grade_company,grade,condition,is_verified`.
Accepted sale types must match the current live database constraint:
`auction`, `fixed_price`, `offer_accepted`, `estimate`, and `unknown`. The current
schema does not independently represent completed-vs-active fixed-price sales;
do not import a record if that distinction is required for safe display. A
schema migration is needed before richer sale-status labels can be stored.
Timestamps must include a timezone. Source record IDs must be unique within a
provider. Any attempt to set `is_verified=true` is rejected; all imported
observations remain unverified until independently reviewed.

Only use a source with explicit permission for CardVault's commercial use,
retention, and display. Do not scrape marketplace pages or assume a public URL
grants data or image rights.

## Variants CSV

Required columns: `card_id,variant_name,source_evidence_url`.
The source evidence URL must be HTTPS and point to a reliable checklist or
manufacturer/provider reference. Variants without evidence are rejected.

Optional: `set_parallel_name,finish,language,rarity,serial_number,print_run,metadata`.
Use one canonical base card, then describe its parallel/insert/finish as a
variant. Keep a card's serial number (for example, 07/25) separate from the
variant's print run (25). Do not infer a parallel from image colour alone.
Metadata must be a JSON object when supplied.

## Set parallels CSV

Required columns: `set_id,name,source_evidence_url`.
Optional: `insert_name,parallel_color,print_run,metadata`.

The source evidence URL must be HTTPS. A supplied print run must be a positive
integer. Duplicate set + insert + parallel names are rejected. This validates
set-level definitions only; it does not create card-specific variants.

## Before any import

1. Confirm every card and set reference exists and matches the supplied IDs.
2. Confirm source permissions and image rights evidence.
3. Review duplicates, variant naming, currency, grade, sale type, and outliers.
4. Keep image rights pending and price observations unverified until approved.
5. Review a separate migration/import PR, run it in a non-production environment,
   and verify row counts and sample records before any production rollout.

This tool is a gate against malformed data, not a licence checker or an importer.

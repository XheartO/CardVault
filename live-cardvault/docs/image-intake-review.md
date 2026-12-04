# CardVault image intake and rights approval

Status: proposal only. The accompanying SQL file is not applied to production.

## Intake design

1. Collector selects the exact catalog card and, when applicable, exact variant.
2. Upload goes to a private `card-image-submissions` bucket under a path prefixed by the authenticated user ID.
3. Contributor selects a source basis:
   - User-submitted: confirm they own the image or have authority to submit it, and explicitly grant CardVault permission to store, display, and reuse it in the service.
   - Licensed / permission granted: provide the licence or written permission evidence URL and attribution requirements.
   - Public domain: provide evidence for the public-domain basis.
4. The submission row is created as `pending_review`. The contributor can view their own submission, but cannot approve or publish it.
5. A trusted moderator checks exact card/printing match, evidence, consent, attribution, duplicates, image quality, and whether the licence permits commercial display and storage.
6. Only after approval does a trusted server-side workflow copy the object into the public catalog image bucket and create a `card_images` row with the corresponding accepted `license_status`.
7. Rejection or takedown marks the submission record and removes the public object, database image row, embedding, and cached derivatives as appropriate.

## Non-negotiable safeguards

- Do not allow client code to write `license_status=licensed`, `public_domain`, `user_submitted`, or `permission_granted` directly into `card_images`.
- Never publish a pending image or treat a successful upload as proof of rights.
- Keep original evidence and reviewer audit fields.
- Use a private staging bucket. The existing public `card-images` bucket remains unchanged until the app's delivery dependencies are reviewed.
- A public image URL or API response is not a licence.
- Do not upload images from marketplaces, search results, competing apps, or private scans without explicit reuse permission.
- Never put a Supabase service-role key in the mobile/web client.
- Moderation and takedown must be performed server-side and be auditable.

## Why this is not activated yet

The current live database has 18,154 front-image records and all are unverified. The current public catalog-image bucket serves objects publicly. Before any new image is published, CardVault needs this private staging flow, an actual consent screen, a moderation interface, and a tested server-side approval/takedown path.

The SQL proposal creates a private staging table and bucket with owner-scoped insert/read policies. It intentionally does not create a client approval policy or publish images. Review the exact migration, Storage permissions, and moderator identity model before applying it.

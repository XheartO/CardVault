# First-scan beta readiness

## Scope

This change improves the existing first-run guide without changing scan behavior, pricing, authentication, catalog data, or production configuration.

## First-run path

1. A member with an empty collection sees the home starter panel.
2. Tapping **Scan your first card** opens the existing Scan tab.
3. The scanner requests the rear camera and shows the card guide.
4. The member captures a front or back image.
5. The app presents the identified card or asks the member to choose/correct a candidate.
6. The member reviews the card detail and explicitly saves it.
7. The collection refreshes after save.

The revised starter copy makes the review-before-save step explicit and reinforces the free identification, image, and available-price promise.

## UX rules

- Do not promise a fixed identification time.
- Do not imply every card is currently supported or guaranteed to match.
- Do not show a price as an estimate when there is no supporting sale data.
- Never save a card automatically from an uncertain match.
- Keep manual lookup and gallery upload available as fallbacks.
- Keep the free identification path free of subscription prompts.

## Beta QA checklist

- [ ] New member with an empty collection sees the starter panel.
- [ ] Guest and signed-in members can open the scanner.
- [ ] Camera permission accepted: rear camera starts and capture works.
- [ ] Camera permission denied: retry and photo upload remain available.
- [ ] Clear front image: result is shown and user can review before saving.
- [ ] Back image: scanner accepts it and returns a candidate or a clear no-match state.
- [ ] Ambiguous image: no automatic collection save occurs.
- [ ] User can correct the candidate or use set + card-number lookup.
- [ ] Save returns to the scanner and collection count refreshes.
- [ ] Offline capture is queued only where supported and never silently discarded.
- [ ] Small-screen layout remains usable without horizontal overflow.

## Product metrics to instrument

- Home starter impression.
- Starter-to-scan tap-through.
- Camera permission success/failure.
- Capture-to-result duration.
- Confirmed identification vs. candidate correction vs. no match.
- Result-to-save conversion.
- First saved card within the first session.
- Return scan within seven days.

Do not report a first-scan-under-one-minute claim until measured against a defined beta cohort.

## Infrastructure review note

A read-only Supabase advisor check on 2026-12-29 returned warnings involving SECURITY DEFINER function execution grants, mutable search paths on three risk helpers, anonymous-role policies, and leaked-password protection being disabled. These findings require function-by-function review against intended worker, anonymous-member, and authenticated-member access before any permission changes. Do not blanket-revoke grants: the app relies on controlled RPCs for scanning, collection, progression, and marketplace workflows.

## Release boundary

This change is on a separate feature branch. It is not merged to the base branch and has not been promoted to production. Validate the beta checklist on a preview before merge.

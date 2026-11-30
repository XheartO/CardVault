# Release readiness checklist

## App source and build
- [ ] Import the existing working app source from its workspace.
- [ ] Confirm framework, dependency versions, routes, build scripts, and current deployment.
- [ ] Confirm clean install and production build.
- [ ] Add automated smoke tests for sign-in, navigation, collection, and scan flow.
- [ ] Confirm iOS, Android, and web behavior for supported surfaces.

## Authentication and privacy
- [ ] Confirm email/password and any OAuth flows.
- [ ] Enable leaked-password protection.
- [ ] Decide whether anonymous sign-ins are required.
- [ ] Verify RLS isolation across two test accounts.
- [ ] Verify private scan object access and deletion.
- [ ] Confirm no service-role key or secret is shipped to the client.

## Scanner
- [ ] Deploy a compatible inference service.
- [ ] Configure CARDVAULT_INFERENCE_URL and CARDVAULT_INFERENCE_SECRET in Supabase secrets.
- [ ] Verify exact SigLIP checkpoint and preprocessing against catalog embeddings.
- [ ] Validate OCR output and confidence calibration.
- [ ] Test front and back capture, image limits, retries, and failure states.
- [ ] Validate top-3 candidates and human confirmation.
- [ ] Clearly distinguish identification from authentication and grading.

## Data and pricing
- [ ] Verify catalog image licensing and attribution before public display.
- [ ] Validate sale provenance, completed-sale status, currency, grade, and variant.
- [ ] Separate asking prices and estimates from verified sales.
- [ ] Publish coverage and freshness indicators.
- [ ] Add category coverage beyond basketball only after validation.

## Marketplace
- [ ] Implement server-authoritative listing and order state.
- [ ] Add payment provider integration and webhook verification.
- [ ] Define shipping, cancellations, refunds, chargebacks, and seller protections.
- [ ] Implement private evidence-based disputes and auditable case status.
- [ ] Add fraud/risk controls and abuse reporting.

## Launch
- [ ] Configure production domains and hosting.
- [ ] Configure monitoring, error reporting, backups, and incident response.
- [ ] Review privacy policy, terms, marketplace rules, and data retention.
- [ ] Complete accessibility and performance checks.
- [ ] Perform a staged release before broad launch.

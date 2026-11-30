# Security policy

## Secrets

- Never commit environment files, Supabase service-role keys, database passwords, inference secrets, OAuth tokens, signing keys, or private credentials.
- Commit only an environment example containing variable names and safe placeholders.
- Store backend secrets in Supabase project secrets or the hosting provider's secret manager.
- The Supabase anon or publishable key may be used by a client only with correctly configured Row Level Security (RLS). It is not a substitute for backend authorization.

## Data handling

- Treat scan images, identity/profile data, collection contents, order details, and dispute evidence as private user data.
- Keep original scan uploads in private storage. Use short-lived signed URLs only when necessary.
- Do not log image bytes, tokens, credentials, or sensitive personal information.
- Apply least-privilege access to tables, storage buckets, RPCs, and Edge Functions.

## Card integrity

- A visual catalog match does not authenticate a physical card.
- Do not promise a grade or condition from a photo.
- Clearly label uncertain matches and show alternatives.
- Keep provenance and source metadata for catalog images and market observations.

## Change control

- Review RLS policies and function grants whenever database access paths change.
- Review migrations for destructive operations before applying them.
- Rotate any credential that is accidentally exposed; deleting it from the latest commit is not sufficient.

# Existing app source handoff

## Goal

Bring the already usable CardVault app from its separate workspace into this private repository without rebuilding it or disrupting the live Supabase project.

## Required export

Export the complete application source, including:
- App source and route/screen structure
- Package/dependency manifests and lockfile
- Build configuration
- Static assets that are permitted to be redistributed
- Existing tests and scripts
- Setup and deployment instructions
- Any required configuration variable names (never their secret values)

If the workspace cannot push directly to GitHub, provide a ZIP of the source for import. A preview link or screenshots are not a source-code export.

## Before committing

- Preserve the existing working app.
- Do not overwrite or reset Supabase tables, storage, auth users, or production data.
- Do not include environment files, API keys, Supabase service-role keys, database passwords, inference secrets, access tokens, private user data, scan images, or model weights.
- Review the export for secrets and generated build/cache files.
- Add a safe environment example with variable names and placeholders only.
- Include a README describing the framework, run/build commands, environment variables, and current deployment.
- Import the app on a dedicated branch first if practical, then review before merging to main.

## Integration review after import

1. Identify actual framework and app entry point.
2. Map current screens and flows. Do not remove working features.
3. Identify Supabase client initialization and environment variables.
4. Check that client-side code never contains a service-role key.
5. Review RLS assumptions and API calls against the live schema.
6. Check scanner flow against SCANNER.md.
7. Add tests and a safe deployment workflow.
8. Confirm the app still builds and works before changing production deployment.

## Team workflow

- Product owner: final product decisions and acceptance.
- App implementation: existing app maintainer / Muse, once available.
- Catalog research: Grok, with provenance and licensing notes for every data source.
- Backend, scanner architecture, security review, and QA: ChatGPT support.
- Shared source of truth: this GitHub repository.
- Shared live data source: Supabase.

No collaborator or AI agent should assume it has access merely because the repository exists. Repository access must be explicitly granted through GitHub.

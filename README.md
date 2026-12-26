# IridesMint

**Point. Scan. Know.** A trading-card scanner, identifier, pricing intelligence and collection platform.

IridesMint helps collectors identify supported cards, understand available market evidence, and organize their collections. The catalog will expand continuously after the core product launches; launch does not depend on having every card ever printed.

## Repository layout

This repository currently contains two app codebases:

- **`live-cardvault/`** is the recovered Vite + React web app and current deployed product source. It connects to Supabase for catalog, scan sessions, pricing and cloud collections. See [live app README](live-cardvault/README.md).
- **`app/` and root Expo configuration** are a separate Expo + React Native prototype. Its local collection, camera and account flows are not the deployed web product.

The current Vercel preview is built from `iridesmint/lb0-everything`. Production promotion and project-root changes require separate end-to-end verification.

## Core launch scope

1. Front/back card capture with clear retake and upload states.
2. Card identification with top candidates, OCR support and an honest no-match path.
3. Market estimates distinguishing completed sales, asking/market data and untyped recorded observations.
4. Explicit currency, condition, grade, variant, source and freshness.
5. Persistent cloud collection with private user data.
6. A category-aware catalog that can grow after launch without claiming universal coverage prematurely.

The peer-to-peer marketplace is a separate milestone. Listings and offers are not equivalent to payment processing, escrow, refunds or fulfilment. Do not claim checkout is live until those systems are integrated and audited.

## Live backend snapshot

See [the current launch-readiness audit](docs/LAUNCH_READINESS_2026-12-25.md) for the Supabase catalog snapshot, evidence quality and launch gates.

## Run the deployed web app locally

```bash
cd live-cardvault
npm install
npm run dev
npm test
npm run build
```

Use `.env.example` for local configuration. Never commit real environment values, service-role keys, worker credentials, tokens or private user data.

## Safety and release discipline

- Keep scan photos private by default.
- Identification is not authentication, condition assessment or a grading guarantee.
- Do not present estimates or asking prices as completed sales.
- Do not redistribute images without documented rights.
- Review schema migrations and rollback plans before applying them.
- Use preview deployments and end-to-end tests before production promotion.
- Keep billing disabled until approved pricing, provider setup, legal/tax review and test-mode verification are complete.

See [Security](SECURITY.md), [Architecture](docs/ARCHITECTURE.md), [Data and rights](docs/DATA_AND_RIGHTS.md), and the [launch-readiness audit](docs/LAUNCH_READINESS_2026-12-25.md).

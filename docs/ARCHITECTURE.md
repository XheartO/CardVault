# CardVault architecture

## Product shape

CardVault aims to support sports cards and trading-card games across a single ecosystem:

- Discovery and card identification
- User collections and portfolio views
- Market observations and price history
- Listings, offers, and eventually auctions
- Orders, shipping, seller reputation, and dispute resolution

The system must distinguish:
- **Card identity:** the canonical catalog record (set, year, number, subject, variant).
- **Physical copy:** a particular card owned or listed by a user.
- **Grade/certification:** a third-party grading result, not inferred as fact from a photo.
- **Market observation:** a sourced sale or estimate tied to currency, date, grade, and variant.

## Intended technical shape

    Expo / React Native client (iOS, Android, web)
                    |
          authenticated Supabase client
                    |
       Supabase Auth + Postgres + RLS
            |                 |
        pgvector          Collections,
        catalog           listings, prices
        embeddings
            |
      Private Storage for user scan images
            |
      Edge Functions for trusted orchestration
            |
      Hosted vision/OCR inference service
             (SigLIP + OCR)

This is the target architecture, not a claim that every component is already wired into the user-facing app.

## Existing backend groundwork

The connected Supabase project already contains catalog, subject, set, image, price-observation, scan-session, collection, and marketplace tables. It also has a private card-scans bucket and a public card-images bucket.

A scan-card Edge Function has been deployed with JWT verification. It expects a hosted inference endpoint configured through Supabase secrets:
- CARDVAULT_INFERENCE_URL
- CARDVAULT_INFERENCE_SECRET

The inference service must return a 768-dimensional embedding compatible with the catalog embedding model, plus OCR fields. The Edge Function is not production-operational until the endpoint, preprocessing compatibility, and secrets are configured and tested.

## Architecture rules

1. Supabase remains the source of truth for live catalog and user data.
2. Never duplicate live user data into a client-side artifact database as an independent source of truth.
3. Keep heavy model inference outside Postgres and normally outside Edge Functions.
4. Match inference preprocessing, normalization, model weights, and embedding dimensions to the catalog vectors.
5. Use RLS for user-owned records and least-privilege service access.
6. Keep marketplace payments and order state server-authoritative.
7. Design category-specific metadata without hardcoding the product to basketball or Pokémon.

## Before changing the existing app

First inspect its actual source, dependencies, routes, and environment configuration. Then map its current screens and data flows to this architecture. Prefer incremental integration over a rewrite.

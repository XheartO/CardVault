# Scanner pipeline

## Intended flow

1. User captures the front of a card. Back capture is requested when it materially improves the match or when the workflow needs certification or variant details.
2. Client validates file type and size, then uploads the image to the private card-scans bucket.
3. Client creates a pending scan session linked to the authenticated user.
4. Authenticated client invokes the scan-card Edge Function.
5. Edge Function verifies ownership and retrieves the private image.
6. A hosted inference service computes a SigLIP embedding and OCR output.
7. Edge Function calls the vector matching RPC, enriches candidates with catalog metadata, and combines visual similarity with OCR agreement.
8. Return a ranked shortlist with confidence and a clear request for user confirmation when evidence is ambiguous.
9. Save the confirmed card identity to the user's collection only after explicit confirmation.

## Current implementation status

- A JWT-protected scan-card Edge Function is deployed.
- The function expects CARDVAULT_INFERENCE_URL and CARDVAULT_INFERENCE_SECRET Supabase secrets.
- The inference response contract is an object with an embedding array of exactly 768 numeric values and an ocr object containing text, card_number, subject_name, set_name, and year.
- The function uses image similarity plus OCR agreement and a conservative auto-match threshold. Ambiguous matches should be confirmed by the user.
- Existing scan records show that matching data has been written, but OCR verification and a complete front/back user-facing capture flow still need validation.
- No inference URL or secret has yet been confirmed. Therefore the live scan pipeline is **not yet end-to-end operational**.

## Model compatibility checklist

The existing catalog vectors were generated using open_clip:ViT-B-16-SigLIP/webli with 768 dimensions. Before connecting inference, verify all of the following:

- Exact model/checkpoint and model revision
- Image resize/crop/interpolation and normalization
- RGB conversion and orientation handling
- Embedding extraction layer and projection
- L2 normalization behavior
- Output dimension exactly 768
- Consistent handling of slabs, glare, rotation, borders, and backgrounds

A model with the same name but different preprocessing can produce incompatible vectors.

## Product safeguards

- Never label a visual match as authentication.
- Never claim PSA/BGS/CGC grade or guarantee condition from an image.
- Show top candidates and explain uncertainty.
- Use OCR as a second signal, not unquestioned truth.
- Ask for back-side capture when needed.
- Do not automatically add a low-confidence match to a collection.
- Keep raw scan images private and delete them according to a documented retention policy.

## Validation plan

Test across raw and slabbed cards, different lighting, glare, angles, sleeves, language/text variation, duplicates, parallels, and cards with similar artwork. Track top-1 accuracy, top-3 recall, confidence calibration, false-positive rate, and manual-confirmation rate. Use held-out images not used to build the reference embeddings.

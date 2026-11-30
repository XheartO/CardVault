# CardVault scanner inference service

**Status:** Contract defined; hosted inference service not yet connected.

The Supabase Edge Function `scan-card` is the authenticated orchestration layer. It does not contain the vision model. A separate HTTPS inference service must receive the private scan image, produce the same 768-dimensional embedding space used by the catalog reference images, and return OCR fields.

## Current integration contract

Supabase Edge Function secrets:

- `CARDVAULT_INFERENCE_URL`: HTTPS endpoint for the inference service.
- `CARDVAULT_INFERENCE_SECRET`: high-entropy shared secret used only for server-to-server authentication.

The Edge Function sends:

```http
POST /<configured-endpoint>
Authorization: Bearer <CARDVAULT_INFERENCE_SECRET>
Content-Type: application/json
```

```json
{
  "image_base64": "<base64-encoded image bytes>",
  "content_type": "image/jpeg",
  "model": "open_clip:ViT-B-16-SigLIP/webli"
}
```

Expected successful response:

```json
{
  "embedding": [0.01, -0.02],
  "ocr": {
    "text": "optional raw OCR text",
    "card_number": "57",
    "subject_name": "Michael Jordan",
    "set_name": "1986-87 Fleer",
    "year": "1986"
  },
  "model_version": "siglip-b16-webli-cardvault-v1"
}
```

The example embedding above is abbreviated for documentation. A real response must contain exactly 768 finite numeric values. OCR is optional, and each OCR field may be omitted or null.

## Non-negotiable compatibility checks

The database's stored reference embeddings were generated using `open_clip:ViT-B-16-SigLIP/webli` and have 768 dimensions. Matching quality depends on using the same model weights, image preprocessing, projection, output normalization, and vector interpretation.

Before connecting a new inference host:

1. Obtain the exact model checkpoint and preprocessing implementation used to create the existing reference vectors.
2. Verify the model architecture and checkpoint load correctly.
3. Verify input resizing, crop policy, RGB conversion, normalization, projection, and L2 normalization against the original embedding-generation code.
4. Run the same held-out card photos used for the original visual matching proof of concept.
5. Confirm the expected card ranks and record top-1 similarity plus top-1/top-2 margin. Do not tune thresholds against the test set.
6. Test multiple categories, raw and slabbed cards, glare, rotation, low light, and partial occlusion.
7. Only then configure the two Supabase secrets and run authenticated end-to-end scans.

Do not substitute a similarly named SigLIP checkpoint or a generic CLIP embedding endpoint. Different preprocessing or weights can make existing vectors incompatible even when dimensions match.

## Security requirements for the host

- HTTPS only.
- Require the shared bearer secret; compare it safely and never log it.
- Reject missing/invalid image payloads and unsupported content types.
- Enforce a request-size limit. The current Edge Function limits downloaded images to 10 MB.
- Apply request timeouts and bounded concurrency.
- Do not retain uploaded user images after inference unless a documented retention policy requires it.
- Do not log base64 images, credentials, or personally identifying metadata.
- Return generic errors to callers; keep diagnostic details in restricted server logs.
- Pin model and dependency versions.
- Provide a health endpoint that reports readiness without exposing secrets or model files.

## Cost and deployment decision

A free CPU host may be suitable for a prototype but may be too slow or sleep between requests. A reliable production scanner may require a paid GPU or always-on CPU service. Do not promise an always-free production deployment until cold-start behavior, throughput, image limits, and host pricing have been tested.

The model checkpoint is currently held in the Muse workspace and is not in this repository. Do not upload the 812 MB model file to GitHub. On the December 5 handoff, obtain the exact checkpoint provenance and inference/preprocessing scripts, then choose a host based on measured latency and cost.

## Current behavior without inference secrets

If either secret is absent, `scan-card` returns HTTP 503 with a clear "Recognition service is not connected yet" response. This is intentional. Do not fake a successful scan or set placeholder secrets.

## Launch acceptance criteria

- [ ] Correct, provenance-confirmed model and preprocessing.
- [ ] Hosted inference service deployed with HTTPS and authentication.
- [ ] Supabase secrets configured without exposing them to clients or GitHub.
- [ ] End-to-end authenticated scan works for a user-owned session.
- [ ] A user cannot process another user's scan session.
- [ ] Missing/invalid image, unsupported type, oversized image, timeout, and model failure are handled safely.
- [ ] At least 100 held-out test images evaluated across supported categories.
- [ ] Confidence calibration and manual-confirmation behavior reviewed.
- [ ] Privacy, retention, and operating cost documented.

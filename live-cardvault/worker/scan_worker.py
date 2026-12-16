#!/usr/bin/env python3
"""CardVault Phase 2 ("Trust") scan worker (Option A async worker).

Watches public.scan_sessions for 'pending' rows, embeds the session photo
with the local open_clip SigLIP ViT-B-16/webli model (the exact model that
produced the stored reference embeddings), calls the match_cards RPC for the
top 3, runs OCR verification on the photo, applies the confidence rules, and
writes the result back via complete_scan / fail_scan.

OCR engine: RapidOCR-onnxruntime, installed in ~/workspace/cardvault/.venv.
Chosen over Tesseract because the engine AND its ONNX models ship inside the
pip package in the venv (~/workspace persists across VM replacement), so
nothing vanishes on reboot — no apt install, no /etc state, no
ensure-worker.sh change needed. First-use cost is ~5s engine init + ~7-10s
per photo on CPU; OCR failure never fails a scan (verdict "unknown",
embedding-only rules).

Preprocessing and model loading are byte-for-byte the same as
scripts/embed_fleer_images.py and scripts/embed_set_images.py so query
embeddings match the stored references.

Phase 2 sets: all six — Fleer, Hoops, Prizm, Topps, Topps Chrome, Pokemon
Base Set. Set ids are resolved at startup via PostgREST with hardcoded
fallbacks (resolved 2026-11-28).

Run under systemd (cardvault-scan-worker.service). Env comes from
worker/.env (SUPABASE_URL, SUPABASE_ANON_KEY, WORKER_EMAIL, WORKER_PASSWORD).
The anon key is public by design (it ships in client apps). The four scan
queue RPCs are called as a dedicated worker user. The password, access token
and signed photo links are never printed, logged or stored in the database.
"""
import io
import json
import logging
import os
import re
import signal
import sys
import tempfile
import time
from pathlib import Path
from urllib.parse import unquote, urlsplit

import requests
import torch
from PIL import Image

import ocr_rules  # card-number rules shared with the client (src/scanRules.js)

ROOT = Path(__file__).resolve().parent.parent  # ~/workspace/cardvault
# (Do NOT use Path.home(): under systemd User=root it resolves to /root.)
MODEL_PATH = str(ROOT / "models/siglip-b16-webli-oc.safetensors")
MODEL_NAME = "ViT-B-16-SigLIP"
MODEL_LABEL = "open_clip:ViT-B-16-SigLIP/webli"

# Phase 2 set ids — all six sets, resolved 2026-11-28 from the sets table.
# The worker re-resolves them at startup via PostgREST and uses the lookup
# when it works; these are fallbacks.
SET_ID_FALLBACKS = {
    "Fleer Basketball": "10b4b15f-d3c3-4a5b-8efa-a476a90f13f1",
    "Hoops Basketball": "fe4f6af3-6529-49f6-8ede-6fc302e02066",
    "Prizm Basketball": "2751dd62-915a-4369-8c33-f1d3526d0980",
    "Topps Basketball": "c23b6182-3d08-40f9-bec5-03939faa2ad4",
    "Topps Chrome Basketball": "8004b585-82ca-4768-bc5a-d7e90c3b0acd",
    "Base Set": "0654cfe4-0fad-42b9-805b-57578dd1821d",  # Pokemon Base Set
}

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
ANON_KEY = os.environ.get("SUPABASE_ANON_KEY", "")
WORKER_EMAIL = os.environ.get("WORKER_EMAIL", "")
WORKER_PASSWORD = os.environ.get("WORKER_PASSWORD", "")

# RPCs that must run as the dedicated worker user, not with the public key.
WORKER_RPCS = {
    "claim_next_scan", "complete_scan", "fail_scan", "requeue_stale_scans",
    "get_scan_scope",
}
MAX_PHOTO_BYTES = 10 * 1024 * 1024  # same as the card-scans bucket limit

POLL_SECONDS = 2.0
AUTO_ACCEPT_SIM = 0.85
AUTO_ACCEPT_MARGIN = 0.05
HTTP_TIMEOUT = 30

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
    stream=sys.stdout,
)
log = logging.getLogger("scan_worker")

STOP = False


def _handle_signal(signum, frame):
    global STOP
    log.info("received signal %s, shutting down after current scan", signum)
    STOP = True


signal.signal(signal.SIGTERM, _handle_signal)
signal.signal(signal.SIGINT, _handle_signal)


def load_model():
    """Same loader as scripts/embed_fleer_images.py / embed_set_images.py."""
    import open_clip

    log.info("loading %s (%s) ...", MODEL_NAME, MODEL_PATH)
    model, _, preprocess = open_clip.create_model_and_transforms(
        MODEL_NAME, pretrained=MODEL_PATH
    )
    model.eval()
    # sanity: embedding dim must be 768 (the card_images.embedding width)
    with torch.no_grad():
        probe = preprocess(Image.new("RGB", (64, 64)))
        dim = model.encode_image(probe.unsqueeze(0)).shape[1]
    log.info("%s: embedding dim %d", MODEL_NAME, dim)
    if dim != 768:
        raise RuntimeError(f"embedding dim mismatch: {dim} != 768")
    return model, preprocess


def embed_photo(model, preprocess, image_bytes: bytes):
    """Embed one photo, same as the reference pipeline: preprocess, encode,
    L2-normalize -> 768-dim list of floats."""
    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    with torch.no_grad(), torch.inference_mode():
        feats = model.encode_image(preprocess(img).unsqueeze(0))
        feats = torch.nn.functional.normalize(feats, dim=-1)
    return [round(float(x), 6) for x in feats[0]]


_TOKEN = {"value": None, "expires_at": 0.0}


def worker_token() -> str:
    """Access token for the worker user; signs in again shortly before expiry."""
    if _TOKEN["value"] and time.time() < _TOKEN["expires_at"] - 60:
        return _TOKEN["value"]
    r = requests.post(
        f"{SUPABASE_URL}/auth/v1/token",
        params={"grant_type": "password"},
        headers={"apikey": ANON_KEY, "Content-Type": "application/json"},
        json={"email": WORKER_EMAIL, "password": WORKER_PASSWORD},
        timeout=HTTP_TIMEOUT,
    )
    r.raise_for_status()
    data = r.json()
    _TOKEN["value"] = data["access_token"]
    _TOKEN["expires_at"] = time.time() + float(data.get("expires_in", 3600))
    return _TOKEN["value"]


def rpc(fn: str, payload: dict, timeout: int = HTTP_TIMEOUT):
    """Call a PostgREST RPC. Queue RPCs use the worker user's token, the rest
    use the anon key. Retries transient failures."""
    url = f"{SUPABASE_URL}/rest/v1/rpc/{fn}"
    last_exc = None
    for attempt in range(3):
        try:
            bearer = worker_token() if fn in WORKER_RPCS else ANON_KEY
            headers = {
                "apikey": ANON_KEY,
                "Authorization": f"Bearer {bearer}",
                "Content-Type": "application/json",
                "Prefer": "return=representation",
            }
            r = requests.post(url, headers=headers, json=payload, timeout=timeout)
            r.raise_for_status()
            return r.json()
        except requests.RequestException as e:
            last_exc = e
            body = ""
            if getattr(e, "response", None) is not None:
                body = (e.response.text or "")[:500]
                if e.response.status_code == 401:
                    _TOKEN["value"] = None  # sign in again on the next attempt
            log.warning("rpc %s attempt %d failed: %s %s", fn, attempt + 1, e, body)
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"rpc {fn} failed after 3 attempts: {last_exc}")


def load_ocr_engine():
    """Load RapidOCR-onnxruntime. Returns None (OCR disabled, embedding-only)
    instead of raising — OCR must never take the worker down."""
    try:
        from rapidocr_onnxruntime import RapidOCR

        engine = RapidOCR()
        log.info("RapidOCR engine loaded")
        return engine
    except Exception as e:
        log.warning("RapidOCR unavailable (%s); scans run embedding-only", e)
        return None


def _normalize(s: str) -> str:
    """Lowercase, strip everything but alphanumerics (for name matching)."""
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def _normalize_number(s: str):
    """Card number as plain digits, no '#', no leading zeros; None if empty."""
    if s is None:
        return None
    digits = re.sub(r"\D", "", str(s))
    if not digits:
        return None
    return str(int(digits))


def extract_card_number(raw_text: str):
    """Preferred card number from OCR text ('#57' wins; 'N/M' only as a
    fallback). Rules live in ocr_rules.py, shared with the client."""
    return ocr_rules.card_number(raw_text)


def run_ocr(engine, image_bytes: bytes):
    """Run OCR on photo bytes. Returns the raw recognized text (lines joined
    with newlines) or None when nothing was read. Raises on engine error —
    the caller converts that to verdict 'unknown'."""
    if engine is None:
        return None
    tmp = tempfile.NamedTemporaryFile(suffix=".jpg", delete=False)
    try:
        tmp.write(image_bytes)
        tmp.close()
        result, _elapse = engine(tmp.name)
        if not result:
            return None
        lines = [text for _box, text, _conf in result if text]
        text = "\n".join(lines).strip()
        return text or None
    finally:
        try:
            os.unlink(tmp.name)
        except OSError:
            pass


def ocr_verify(engine, image_bytes: bytes, top1: dict):
    """Cross-check the top-1 embedding match against OCR text.

    Returns (ocr_block, verdict, raw_text) where ocr_block is the dict
    persisted in candidates['ocr']. Never raises: any OCR failure yields
    verdict 'unknown' with nulls.
    Verdict rules:
      agree    — OCR number matches top1 (name also matches, or the name
                 does not contradict — i.e. absence of the name in the
                 OCR text is not a contradiction).
      disagree — OCR number differs from top1 AND identify_card finds that
                 number as a different card in the same set.
      unknown  — no usable text, no number read, or a differing number that
                 matches no card in the set (likely an OCR misread).
    Limitation: a different player's name in the text can only be detected
    as 'disagree' via the number cross-check above — the worker has no
    player roster to match names against, so a name-only contradiction
    without a readable number yields 'unknown', not 'disagree'.
    """
    empty = {
        "raw_text": None,
        "name": None,
        "number": None,
        "name_match": None,
        "number_match": None,
        "verdict": "unknown",
    }
    try:
        raw_text = run_ocr(engine, image_bytes)
    except Exception as e:
        log.warning("OCR failed, verdict unknown: %s", e)
        return dict(empty), "unknown", None
    if not raw_text:
        return dict(empty), "unknown", None

    ocr_numbers = ocr_rules.card_numbers(raw_text)
    ocr_number = ocr_numbers[0] if ocr_numbers else None
    top1_number = _normalize_number(top1.get("card_number"))
    name_match = None
    norm_name = _normalize(top1.get("subject_name"))
    if norm_name:
        name_match = norm_name in _normalize(raw_text)
    number_match = None
    if ocr_number is not None and top1_number is not None:
        # Any number read counts: a Pokemon card prints '4/102' next to a
        # Pokedex '#6', and '#' is now preferred, so check every candidate.
        number_match = top1_number in ocr_numbers

    block = {
        "raw_text": raw_text,
        "name": top1.get("subject_name") if name_match else None,
        "number": ocr_number,
        "numbers": ocr_numbers,
        "name_match": name_match,
        "number_match": number_match,
        "verdict": "unknown",
    }

    if number_match is True:
        block["verdict"] = "agree"
        return block, "agree", raw_text
    if number_match is False:
        # A different number: disagree only if it is a real card in the
        # same set (via identify_card); otherwise likely an OCR misread.
        try:
            rows = rpc(
                "identify_card",
                {
                    "p_set_id": top1.get("set_id"),
                    "p_card_number": ocr_number,
                },
            )
            if rows:
                other_id = rows[0].get("card_id")
                if other_id and str(other_id) != str(top1.get("card_id")):
                    block["verdict"] = "disagree"
                    return block, "disagree", raw_text
        except Exception as e:
            log.warning("identify_card cross-check failed (%s); verdict unknown", e)
        return block, "unknown", raw_text
    # No number read: per spec, name alone does not make 'agree'.
    return block, "unknown", raw_text


def resolve_all_set_ids() -> list:
    """Resolve EVERY set id at startup via PostgREST (all seasons of all
    brands), falling back to the hardcoded Phase 2 ids if the lookup fails.

    NOTE (2026-11-29): the old version keyed ids by brand NAME, so once
    several same-named seasons existed in the catalog only one season
    per brand was searched (last row wins) — e.g. Fleer resolved to
    1989-90 and the 1986-87 Fleer MJ rookie became unfindable through
    the app. All-set scope is the intended Phase 2 behavior: match_cards
    searches every set, and the OCR disagree path resolves inside the
    top-1's (correct) set.
    """
    fallback_ids = list(SET_ID_FALLBACKS.values())
    url = f"{SUPABASE_URL}/rest/v1/sets"
    headers = {
        "apikey": ANON_KEY,
        "Authorization": f"Bearer {ANON_KEY}",
    }
    try:
        r = requests.get(
            url, headers=headers, params={"select": "id"},
            timeout=HTTP_TIMEOUT,
        )
        r.raise_for_status()
        ids = [row["id"] for row in r.json() if row.get("id")]
        if ids:
            log.info("resolved %d sets via PostgREST", len(ids))
            return ids
        log.warning("set lookup returned no ids, using fallback ids")
    except Exception as e:
        log.warning("set lookup failed (%s), using fallback ids", e)
    return fallback_ids


def scan_scope(session_id: str):
    """The set the user picked for this scan, or None for any set. Never
    fails the scan: if the lookup is unavailable (migration not applied yet)
    the scan runs over all sets, exactly as before."""
    try:
        v = rpc("get_scan_scope", {"p_session_id": session_id})
    except Exception as e:
        log.warning("get_scan_scope unavailable (%s); searching all sets", e)
        return None
    return v if isinstance(v, str) and v else None


def redact(text: str) -> str:
    """Strip query strings (signed-link tokens) from error text."""
    return re.sub(r"\?[^\s'\"]+", "?<redacted>", text)


def fetch_photo(photo_url: str, user_id: str) -> bytes:
    """Download a scan photo. photo_url is written by the client, so only a
    signed link into this user's own card-scans folder is accepted."""
    parts = urlsplit(photo_url)
    base = urlsplit(SUPABASE_URL)
    prefix = f"/storage/v1/object/sign/card-scans/{user_id}/"
    path = unquote(parts.path)
    if (
        parts.scheme != "https"
        or parts.netloc != base.netloc
        or not user_id
        or not path.startswith(prefix)
        or ".." in path
        or "\\" in path
        or "%" in path
    ):
        raise RuntimeError("photo_url rejected: not this user's card-scans link")
    with requests.get(
        photo_url, timeout=HTTP_TIMEOUT, allow_redirects=False, stream=True
    ) as r:
        r.raise_for_status()
        if r.status_code != 200:
            raise RuntimeError(f"photo download returned HTTP {r.status_code}")
        data = bytearray()
        for chunk in r.iter_content(65536):
            data.extend(chunk)
            if len(data) > MAX_PHOTO_BYTES:
                raise RuntimeError("photo is larger than 10 MB")
    return bytes(data)


def process_session(model, preprocess, ocr_engine, session: dict, set_ids: list):
    session_id = session["session_id"]
    photo_url = session.get("photo_url")
    log.info("processing session %s", session_id)
    try:
        if not photo_url:
            raise RuntimeError("session has no photo_url")
        photo = fetch_photo(photo_url, str(session.get("user_id") or ""))
        embedding = embed_photo(model, preprocess, photo)
        if len(embedding) != 768:
            raise RuntimeError(f"embedding dim {len(embedding)} != 768")

        vec = "[" + ",".join(f"{x:.6f}" for x in embedding) + "]"
        scope_id = scan_scope(session_id)
        scope = {"set_id": scope_id, "applied": False}
        rows = None
        if scope_id:
            # A picked set must actually narrow the photo match (exact scan
            # inside that set). If the set has no embedded references yet,
            # fall back to all sets and say so; the app then does not treat
            # the result as an in-set answer.
            rows = rpc("match_cards_scoped", {"p_embedding": vec, "p_set_ids": [scope_id]})
            if rows:
                scope["applied"] = True
            else:
                scope["reason"] = "no embedded references in the picked set"
                log.info("session %s: picked set has no embeddings, searching all sets", session_id)
        if not rows:
            rows = rpc("match_cards", {"p_embedding": vec, "p_set_ids": set_ids})
        if not rows:
            raise RuntimeError("match_cards returned no candidates")
        top1 = rows[0]
        margin = top1.get("margin")
        if margin is None:
            margin = (
                top1["similarity"] - rows[1]["similarity"] if len(rows) > 1 else 0.0
            )
        # Phase 2: OCR verification. OCR failure never fails the scan —
        # ocr_verify returns verdict "unknown" and embedding-only rules
        # decide. A "disagree" verdict blocks auto-accept outright.
        ocr_block, verdict, raw_text = ocr_verify(ocr_engine, photo, top1)
        auto_accept = (
            float(top1["similarity"]) >= AUTO_ACCEPT_SIM
            and float(margin) >= AUTO_ACCEPT_MARGIN
            and verdict != "disagree"
        )
        candidates = {
            "top3": [
                {
                    "card_id": row["card_id"],
                    "card_number": row["card_number"],
                    "subject_name": row["subject_name"],
                    "similarity": float(row["similarity"]),
                }
                for row in rows[:3]
            ],
            "margin": float(margin),
            "auto_accept": auto_accept,
            "model": MODEL_LABEL,
            "ocr": ocr_block,
            "scope": scope,
        }
        ok = rpc(
            "complete_scan",
            {
                "p_session_id": session_id,
                "p_card_id": top1["card_id"],
                "p_confidence": float(top1["similarity"]),
                "p_candidates": candidates,
                "p_ocr_text": raw_text,
                "p_ocr_verified": verdict == "agree",
            },
        )
        log.info(
            "session %s done: top1=%s #%s %s sim=%.4f margin=%.4f auto_accept=%s ocr_verdict=%s scope=%s complete_scan=%s",
            session_id,
            top1["card_id"],
            top1["card_number"],
            top1["subject_name"],
            float(top1["similarity"]),
            float(margin),
            auto_accept,
            verdict,
            "set" if scope["applied"] else "all",
            ok,
        )
    except Exception as e:
        error = redact(str(e))[:500]
        # No traceback here: it would repeat the signed link in the log.
        log.error("session %s failed: %s: %s", session_id, type(e).__name__, error)
        try:
            rpc("fail_scan", {"p_session_id": session_id, "p_error": error})
        except Exception as e2:
            log.error("fail_scan for %s also failed: %s", session_id, e2)


def main():
    if not SUPABASE_URL or not ANON_KEY:
        log.error("SUPABASE_URL / SUPABASE_ANON_KEY missing from environment")
        raise SystemExit(1)
    if not WORKER_EMAIL or not WORKER_PASSWORD:
        log.error("WORKER_EMAIL / WORKER_PASSWORD missing from environment")
        raise SystemExit(1)
    try:
        worker_token()
    except Exception as e:
        log.error("worker sign-in failed: %s", e)
        raise SystemExit(1)
    log.info("worker signed in")
    torch.set_num_threads(4)
    model, preprocess = load_model()
    log.info("model loaded: %s", MODEL_LABEL)
    ocr_engine = load_ocr_engine()

    set_ids = resolve_all_set_ids()
    log.info("scan scope: %d sets: %s", len(set_ids), set_ids)

    try:
        n = rpc("requeue_stale_scans", {})
        log.info("requeue_stale_scans at startup: %s", n)
    except Exception as e:
        log.error("requeue_stale_scans failed at startup: %s", e)

    log.info("poll loop running (every %.0fs)", POLL_SECONDS)
    while not STOP:
        try:
            rows = rpc("claim_next_scan", {})
            if rows:
                process_session(model, preprocess, ocr_engine, rows[0], set_ids)
            else:
                time.sleep(POLL_SECONDS)
        except Exception as e:
            log.error("poll loop error: %s", e)
            time.sleep(POLL_SECONDS)
    log.info("scan worker shutting down cleanly")


if __name__ == "__main__":
    main()

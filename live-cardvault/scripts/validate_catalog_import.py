#!/usr/bin/env python3
"""Validate CardVault catalog import CSVs without touching Supabase.

Usage:
  python scripts/validate_catalog_import.py images images.csv
  python scripts/validate_catalog_import.py prices prices.csv
  python scripts/validate_catalog_import.py variants variants.csv

The tool is deliberately dry-run only. It emits normalized JSONL to stdout
only when every row is valid. It never downloads images, calls APIs, or writes
to the database. A separate reviewed import step is required.
"""
from __future__ import annotations

import csv
import json
import sys
from datetime import datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path
from urllib.parse import urlparse

IMAGE_TYPES = {"user_submitted", "licensed", "public_domain", "permission_granted"}
SALE_TYPES = {"auction", "fixed_price", "offer_accepted", "estimate", "unknown"}
SIDES = {"front", "back"}
CURRENCIES = {"USD", "CAD", "EUR", "GBP", "JPY", "AUD"}

def truthy(value: str) -> bool:
    return value.strip().lower() in {"true", "1", "yes", "y"}


def https_url(value: str) -> bool:
    try:
        parsed = urlparse(value.strip())
        return parsed.scheme == "https" and bool(parsed.netloc)
    except ValueError:
        return False


def parse_time(value: str) -> str:
    raw = value.strip().replace("Z", "+00:00")
    dt = datetime.fromisoformat(raw)
    if dt.tzinfo is None:
        raise ValueError("timestamp must include a timezone")
    return dt.isoformat()


def required(row: dict[str, str], fields: list[str], line: int, errors: list[str]) -> None:
    for field in fields:
        if not (row.get(field) or "").strip():
            errors.append(f"row {line}: missing {field}")


def validate_image(row: dict[str, str], line: int, errors: list[str]) -> dict:
    required(row, ["card_id", "side", "storage_path", "source_type"], line, errors)
    side = (row.get("side") or "").strip().lower()
    source_type = (row.get("source_type") or "").strip().lower()
    if side not in SIDES:
        errors.append(f"row {line}: side must be front or back")
    if source_type not in IMAGE_TYPES:
        errors.append(f"row {line}: source_type must be one of {sorted(IMAGE_TYPES)}")
    if source_type == "user_submitted":
        required(row, ["contributor_user_id"], line, errors)
        if not truthy(row.get("rights_confirmed", "")):
            errors.append(f"row {line}: user-submitted image requires rights_confirmed=true")
        if not truthy(row.get("reuse_consent", "")):
            errors.append(f"row {line}: user-submitted image requires explicit reuse_consent=true")
    elif source_type in {"licensed", "public_domain", "permission_granted"}:
        required(row, ["license", "rights_evidence_url"], line, errors)
        if row.get("rights_evidence_url") and not https_url(row["rights_evidence_url"]):
            errors.append(f"row {line}: rights_evidence_url must be HTTPS")
    return {
        "card_id": row.get("card_id", "").strip(),
        "side": side,
        "storage_path": row.get("storage_path", "").strip(),
        "source": source_type,
        "license": (row.get("license") or "").strip() or None,
        "attribution_url": (row.get("attribution_url") or "").strip() or None,
        "license_status": "pending_review",
        "rights_evidence_url": (row.get("rights_evidence_url") or "").strip() or None,
        "contributor_user_id": (row.get("contributor_user_id") or "").strip() or None,
        "rights_confirmed": truthy(row.get("rights_confirmed", "")),
        "reuse_consent": truthy(row.get("reuse_consent", "")),
    }


def validate_price(row: dict[str, str], line: int, errors: list[str]) -> dict:
    required(row, ["card_id", "source", "source_record_id", "sale_price",
                   "currency", "observed_at", "sale_type"], line, errors)
    try:
        price = Decimal(row.get("sale_price", "").strip())
        if not price.is_finite() or price <= 0:
            raise InvalidOperation()
    except (InvalidOperation, AttributeError):
        errors.append(f"row {line}: sale_price must be a positive number")
        price = Decimal("0")
    currency = (row.get("currency") or "").strip().upper()
    if currency not in CURRENCIES:
        errors.append(f"row {line}: unsupported currency {currency!r}")
    sale_type = (row.get("sale_type") or "").strip().lower()
    if sale_type not in SALE_TYPES:
        errors.append(f"row {line}: sale_type must be one of {sorted(SALE_TYPES)}")
    try:
        observed_at = parse_time(row.get("observed_at", ""))
    except (ValueError, TypeError):
        errors.append(f"row {line}: observed_at must be ISO-8601 with timezone")
        observed_at = None
    if truthy(row.get("is_verified", "false")):
        errors.append(f"row {line}: imports cannot self-mark price observations verified")
    source_url = (row.get("source_url") or "").strip()
    if source_url and not https_url(source_url):
        errors.append(f"row {line}: source_url must be HTTPS")
    return {
        "card_id": row.get("card_id", "").strip(),
        "variant_id": (row.get("variant_id") or "").strip() or None,
        "source": row.get("source", "").strip(),
        "source_record_id": row.get("source_record_id", "").strip(),
        "source_url": source_url or None,
        "sale_price": str(price),
        "currency": currency,
        "observed_at": observed_at,
        "sale_type": sale_type,
        "grade_company": (row.get("grade_company") or "").strip() or None,
        "grade": (row.get("grade") or "").strip() or None,
        "condition": (row.get("condition") or "").strip() or None,
        "is_verified": False,
    }


def validate_variant(row: dict[str, str], line: int, errors: list[str]) -> dict:
    required(row, ["card_id", "variant_name", "source_evidence_url"], line, errors)
    evidence_url = (row.get("source_evidence_url") or "").strip()
    if evidence_url and not https_url(evidence_url):
        errors.append(f"row {line}: source_evidence_url must be HTTPS")
    print_run = None
    raw_print_run = (row.get("print_run") or "").strip()
    if raw_print_run:
        if not raw_print_run.isdigit() or int(raw_print_run) <= 0:
            errors.append(f"row {line}: print_run must be a positive integer")
        else:
            print_run = int(raw_print_run)
    metadata = {}
    raw_metadata = (row.get("metadata") or "").strip()
    if raw_metadata:
        try:
            metadata = json.loads(raw_metadata)
            if not isinstance(metadata, dict):
                raise ValueError()
        except (json.JSONDecodeError, ValueError):
            errors.append(f"row {line}: metadata must be a JSON object")
            metadata = {}
    return {
        "card_id": row.get("card_id", "").strip(),
        "variant_name": row.get("variant_name", "").strip(),
        "source_evidence_url": evidence_url or None,
        "set_parallel_name": (row.get("set_parallel_name") or "").strip() or None,
        "finish": (row.get("finish") or "").strip() or None,
        "language": (row.get("language") or "").strip() or None,
        "rarity": (row.get("rarity") or "").strip() or None,
        "serial_number": (row.get("serial_number") or "").strip() or None,
        "print_run": print_run,
        "metadata": metadata,
    }


def validate_parallel(row: dict[str, str], line: int, errors: list[str]) -> dict:
    required(row, ["set_id", "name", "source_evidence_url"], line, errors)
    evidence_url = (row.get("source_evidence_url") or "").strip()
    if evidence_url and not https_url(evidence_url):
        errors.append(f"row {line}: source_evidence_url must be HTTPS")
    print_run = None
    raw_print_run = (row.get("print_run") or "").strip()
    if raw_print_run:
        if not raw_print_run.isdigit() or int(raw_print_run) <= 0:
            errors.append(f"row {line}: print_run must be a positive integer")
        else:
            print_run = int(raw_print_run)
    metadata = {}
    raw_metadata = (row.get("metadata") or "").strip()
    if raw_metadata:
        try:
            metadata = json.loads(raw_metadata)
            if not isinstance(metadata, dict):
                raise ValueError()
        except (json.JSONDecodeError, ValueError):
            errors.append(f"row {line}: metadata must be a JSON object")
            metadata = {}
    return {
        "set_id": row.get("set_id", "").strip(),
        "insert_name": (row.get("insert_name") or "").strip() or None,
        "name": row.get("name", "").strip(),
        "parallel_color": (row.get("parallel_color") or "").strip() or None,
        "print_run": print_run,
        "source_evidence_url": evidence_url or None,
        "metadata": metadata,
    }


def main() -> int:
    if len(sys.argv) != 3 or sys.argv[1] not in {"images", "prices", "variants", "parallels"}:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    kind, filename = sys.argv[1], Path(sys.argv[2])
    if not filename.is_file():
        print(f"Input file not found: {filename}", file=sys.stderr)
        return 2
    validators = {"images": validate_image, "prices": validate_price, "variants": validate_variant, "parallels": validate_parallel}
    rows, errors, seen = [], [], set()
    with filename.open(newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        if not reader.fieldnames:
            print("CSV has no header row", file=sys.stderr)
            return 2
        for line, row in enumerate(reader, start=2):
            normalized = validators[kind](row, line, errors)
            if kind == "images":
                key = (normalized["card_id"], normalized["side"], normalized["storage_path"])
            elif kind == "prices":
                key = (normalized["source"], normalized["source_record_id"])
            elif kind == "variants":
                key = (normalized["card_id"], normalized["variant_name"].casefold())
            else:
                key = (normalized["set_id"], (normalized["insert_name"] or "").casefold(), normalized["name"].casefold())
            if key in seen:
                errors.append(f"row {line}: duplicate import key {key}")
            seen.add(key)
            rows.append(normalized)
    if not rows:
        errors.append("CSV contains no data rows")
    if errors:
        print("\n".join(errors), file=sys.stderr)
        print(f"REJECTED: {len(errors)} issue(s); no output generated.", file=sys.stderr)
        return 1
    for row in rows:
        print(json.dumps(row, ensure_ascii=False, separators=(",", ":")))
    print(f"VALIDATED: {len(rows)} {kind} row(s). Dry-run only; nothing was imported.", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

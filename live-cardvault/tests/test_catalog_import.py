import csv
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "validate_catalog_import.py"


class CatalogImportValidatorTests(unittest.TestCase):
    def run_validator(self, kind, headers, rows):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "manifest.csv"
            with path.open("w", newline="", encoding="utf-8") as handle:
                writer = csv.DictWriter(handle, fieldnames=headers)
                writer.writeheader()
                writer.writerows(rows)
            return subprocess.run(
                [sys.executable, str(SCRIPT), kind, str(path)],
                text=True, capture_output=True, check=False,
            )

    def test_user_image_requires_both_rights_confirmations(self):
        headers = ["card_id", "side", "storage_path", "source_type",
                   "contributor_user_id", "rights_confirmed", "reuse_consent"]
        row = {"card_id": "card-1", "side": "front", "storage_path": "u1/a.jpg",
               "source_type": "user_submitted", "contributor_user_id": "u1",
               "rights_confirmed": "true", "reuse_consent": "false"}
        result = self.run_validator("images", headers, [row])
        self.assertEqual(result.returncode, 1)
        self.assertIn("reuse_consent=true", result.stderr)
        self.assertEqual(result.stdout, "")

    def test_valid_user_image_stays_pending_review(self):
        headers = ["card_id", "side", "storage_path", "source_type",
                   "contributor_user_id", "rights_confirmed", "reuse_consent"]
        row = {"card_id": "card-1", "side": "front", "storage_path": "u1/a.jpg",
               "source_type": "user_submitted", "contributor_user_id": "u1",
               "rights_confirmed": "true", "reuse_consent": "true"}
        result = self.run_validator("images", headers, [row])
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('"license_status":"pending_review"', result.stdout)
        self.assertIn('"reuse_consent":true', result.stdout)

    def test_price_cannot_self_mark_verified(self):
        headers = ["card_id", "source", "source_record_id", "sale_price",
                   "currency", "observed_at", "sale_type", "is_verified"]
        row = {"card_id": "card-1", "source": "provider", "source_record_id": "sale-1",
               "sale_price": "125.50", "currency": "USD",
               "observed_at": "2026-12-03T12:00:00Z",
               "sale_type": "completed_sale", "is_verified": "true"}
        result = self.run_validator("prices", headers, [row])
        self.assertEqual(result.returncode, 1)
        self.assertIn("cannot self-mark", result.stderr)

    def test_variant_rejects_nonpositive_print_run(self):
        headers = ["card_id", "variant_name", "source_evidence_url", "print_run"]
        row = {"card_id": "card-1", "variant_name": "Gold /25", "source_evidence_url": "https://example.com/checklist", "print_run": "0"}
        result = self.run_validator("variants", headers, [row])
        self.assertEqual(result.returncode, 1)
        self.assertIn("positive integer", result.stderr)

    def test_price_sale_type_must_match_live_database_constraint(self):
        headers = ["card_id", "source", "source_record_id", "sale_price",
                   "currency", "observed_at", "sale_type"]
        row = {"card_id": "card-1", "source": "provider", "source_record_id": "sale-2",
               "sale_price": "125.50", "currency": "USD",
               "observed_at": "2026-12-03T12:00:00Z", "sale_type": "completed_sale"}
        result = self.run_validator("prices", headers, [row])
        self.assertEqual(result.returncode, 1)
        self.assertIn("sale_type must be one of", result.stderr)

    def test_variant_requires_https_source_evidence(self):
        headers = ["card_id", "variant_name", "source_evidence_url"]
        row = {"card_id": "card-1", "variant_name": "Gold /25", "source_evidence_url": "not-a-url"}
        result = self.run_validator("variants", headers, [row])
        self.assertEqual(result.returncode, 1)
        self.assertIn("source_evidence_url must be HTTPS", result.stderr)

    def test_parallel_requires_https_source_evidence(self):
        headers = ["set_id", "name", "source_evidence_url"]
        row = {"set_id": "set-1", "name": "Gold /50", "source_evidence_url": "http://example.com"}
        result = self.run_validator("parallels", headers, [row])
        self.assertEqual(result.returncode, 1)
        self.assertIn("source_evidence_url must be HTTPS", result.stderr)

    def test_parallel_rejects_nonpositive_print_run(self):
        headers = ["set_id", "name", "source_evidence_url", "print_run"]
        row = {"set_id": "set-1", "name": "Gold /50", "source_evidence_url": "https://example.com/checklist", "print_run": "0"}
        result = self.run_validator("parallels", headers, [row])
        self.assertEqual(result.returncode, 1)
        self.assertIn("print_run must be a positive integer", result.stderr)

    def test_duplicate_parallel_definition_is_rejected(self):
        headers = ["set_id", "name", "source_evidence_url"]
        row = {"set_id": "set-1", "name": "Gold /50", "source_evidence_url": "https://example.com/checklist"}
        result = self.run_validator("parallels", headers, [row, row])
        self.assertEqual(result.returncode, 1)
        self.assertIn("duplicate import key", result.stderr)

    def test_duplicate_price_provider_record_is_rejected(self):
        headers = ["card_id", "source", "source_record_id", "sale_price",
                   "currency", "observed_at", "sale_type"]
        base = {"card_id": "card-1", "source": "provider", "source_record_id": "sale-1",
                "sale_price": "125.50", "currency": "USD",
                "observed_at": "2026-12-03T12:00:00Z", "sale_type": "completed_sale"}
        result = self.run_validator("prices", headers, [base, base])
        self.assertEqual(result.returncode, 1)
        self.assertIn("duplicate import key", result.stderr)


if __name__ == "__main__":
    unittest.main()

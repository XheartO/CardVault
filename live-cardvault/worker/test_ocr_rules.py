"""Run: python3 -I worker/test_ocr_rules.py   (from live-cardvault/)"""
import json
import pathlib
import sys
import unittest

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import ocr_rules  # noqa: E402

CASES = json.loads((HERE.parent / "test/fixtures/ocr-number-cases.json").read_text())["cases"]


class OcrRules(unittest.TestCase):
    def test_shared_cases(self):
        for c in CASES:
            with self.subTest(text=c["text"]):
                self.assertEqual(ocr_rules.card_number(c["text"]), c["number"])

    def test_hash_comes_before_fraction(self):
        self.assertEqual(ocr_rules.card_numbers("4/102 NO. 6 #6"), ["6", "4"])

    def test_split_glued(self):
        self.assertEqual(ocr_rules.split_glued("41JALEN"), "41 JALEN")
        self.assertEqual(ocr_rules.split_glued("JALEN41"), "JALEN41")

    def test_pokemon_fraction_still_readable(self):
        self.assertEqual(ocr_rules.card_numbers("CHARIZARD 4/102"), ["4"])


if __name__ == "__main__":
    unittest.main()

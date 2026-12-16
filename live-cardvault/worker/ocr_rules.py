"""Card-number rules for OCR text, kept free of heavy imports (no torch) so
they can be unit-tested anywhere. These mirror the client's src/scanRules.js
(ocrNumber): the two must agree. test/fixtures/ocr-number-cases.json is the
shared source of truth, run by both test/scanRules.parity.test.js and
worker/test_ocr_rules.py.

Rules:
  1. '#NNN' wins ('# 57', '#057' -> '57').
  2. Digit-letter glue is split first ('41JALEN' -> '41 JALEN'), so '#41JALEN'
     still reads as 41.
  3. 'N/M' is only a fallback when no '#' number exists. It is skipped when
     N > M (impossible for a card number or a serial). A serial such as
     '23/100' can still look like a card number when nothing else is printed;
     callers that know the card's number should check every candidate.
"""
import re

_GLUE = re.compile(r"(?<=\d)(?=[A-Za-z])")
_HASH = re.compile(r"#\s*0*(\d{1,4})\b")
_FRACTION = re.compile(r"\b0*(\d{1,4})\s*/\s*0*(\d{1,4})\b")


def split_glued(raw_text: str) -> str:
    """Insert a space where a digit runs straight into a letter."""
    return _GLUE.sub(" ", raw_text or "")


def card_numbers(raw_text: str) -> list:
    """Every plausible card number in the text, best first, as plain digits
    without leading zeros. '#' numbers come before 'N/M' numbers."""
    text = split_glued(raw_text)
    out = []
    for m in _HASH.finditer(text):
        n = str(int(m.group(1)))
        if n not in out:
            out.append(n)
    for m in _FRACTION.finditer(text):
        n, total = int(m.group(1)), int(m.group(2))
        if n == 0 or n > total:
            continue
        if str(n) not in out:
            out.append(str(n))
    return out


def card_number(raw_text: str):
    """The preferred card number, or None."""
    nums = card_numbers(raw_text)
    return nums[0] if nums else None

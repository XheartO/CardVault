"""Scope branches of process_session, with the model, OCR and network stubbed.
Run: python3 -I worker/test_scope.py   (from live-cardvault/)"""
import pathlib
import sys
import types
import unittest

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
for name in ("torch", "PIL", "PIL.Image"):  # not needed for these branches
    sys.modules.setdefault(name, types.ModuleType(name))
sys.modules["PIL"].Image = sys.modules["PIL.Image"]
try:
    import requests  # noqa: F401
except ImportError:
    sys.modules["requests"] = types.ModuleType("requests")
import scan_worker as w  # noqa: E402

ROW = lambda cid, sim, num="57", name="Michael Jordan": {
    "card_id": cid, "set_id": "S", "card_number": num, "subject_name": name,
    "similarity": sim, "margin": 0.2,
}


class Scope(unittest.TestCase):
    def run_session(self, scope_result, scoped_rows, all_rows):
        calls = []

        def fake_rpc(fn, payload, timeout=0):
            calls.append((fn, payload))
            if fn == "get_scan_scope":
                if isinstance(scope_result, Exception):
                    raise scope_result
                return scope_result
            if fn == "match_cards_scoped":
                return scoped_rows
            if fn == "match_cards":
                return all_rows
            if fn == "complete_scan":
                return True
            raise AssertionError(fn)

        w.rpc = fake_rpc
        w.fetch_photo = lambda url, uid: b"x"
        w.embed_photo = lambda m, p, b: [0.0] * 768
        w.ocr_verify = lambda e, b, t: ({"verdict": "unknown"}, "unknown", None)
        w.process_session(None, None, None, {"session_id": "sid", "photo_url": "u", "user_id": "uid"}, ["ALL"])
        done = [p for fn, p in calls if fn == "complete_scan"][0]
        return calls, done["p_candidates"]

    def test_any_set_default_unchanged(self):
        calls, cand = self.run_session(None, [], [ROW("a", 0.9)])
        self.assertNotIn("match_cards_scoped", [c[0] for c in calls])
        self.assertEqual(cand["scope"], {"set_id": None, "applied": False})

    def test_picked_set_is_searched_alone(self):
        calls, cand = self.run_session("SET1", [ROW("a", 0.9)], [ROW("z", 0.99)])
        scoped = [p for fn, p in calls if fn == "match_cards_scoped"][0]
        self.assertEqual(scoped["p_set_ids"], ["SET1"])
        self.assertNotIn("match_cards", [c[0] for c in calls])
        self.assertTrue(cand["scope"]["applied"])
        self.assertEqual(cand["top3"][0]["card_id"], "a")

    def test_empty_set_falls_back_and_says_so(self):
        calls, cand = self.run_session("SET1", [], [ROW("z", 0.8)])
        self.assertFalse(cand["scope"]["applied"])
        self.assertEqual(cand["scope"]["set_id"], "SET1")
        self.assertIn("no embedded", cand["scope"]["reason"])
        self.assertEqual(cand["top3"][0]["card_id"], "z")

    def test_scope_lookup_unavailable_searches_all(self):
        calls, cand = self.run_session(RuntimeError("404"), [], [ROW("z", 0.8)])
        self.assertEqual(cand["scope"], {"set_id": None, "applied": False})


if __name__ == "__main__":
    unittest.main()

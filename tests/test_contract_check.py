# Made by Farbod Yekta.
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "python"))
from contract_check import validate  # noqa: E402


class ContractCheck(unittest.TestCase):
    def test_matches_javascript(self):
        cases = json.loads((ROOT / "tests/vectors.json").read_text("utf-8"))["validate"]
        self.assertGreater(len(cases), 5)
        for case in cases:
            with self.subTest(case["name"]):
                self.assertEqual(validate(case["schema"], case["data"]), case["errors"])

    def test_exit_codes_and_junit(self):
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            (d / "schema.json").write_text('{"type":"object","required":["id"]}')
            (d / "good.json").write_text('{"id":1}')
            (d / "bad.json").write_text("{}")
            run = lambda *a: subprocess.run([sys.executable, ROOT / "python/contract_check.py", d / "schema.json", *a], capture_output=True, text=True)
            self.assertEqual(run(d / "good.json").returncode, 0)
            self.assertEqual(run(d / "good.json", d / "bad.json", "--junit", d / "r.xml").returncode, 1)
            self.assertIn('failures="1"', (d / "r.xml").read_text())
            self.assertEqual(run(d / "missing.json").returncode, 2)


if __name__ == "__main__":
    unittest.main()

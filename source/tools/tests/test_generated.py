"""Generated app tables still match the files they are made from.

Run: python3 tools/tests/test_generated.py
"""
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TOOLS = ROOT / "tools"


class Generated(unittest.TestCase):
    def check(self, script):
        r = subprocess.run([sys.executable, str(TOOLS / script), "--check"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_board_js(self):
        self.check("gen_app_data.py")

    def test_ui_boards(self):
        self.check("gen_ui_boards.py")

    def test_ry_models(self):
        self.check("gen_ry_models.py")

    def test_at32_builds(self):
        self.check("gen_at32_builds.py")


if __name__ == "__main__":
    unittest.main()

"""tools/fwtool68.py packs, checks and refuses a MadLions updater file.

The selftest uses a made-up HID device. Nothing here talks to a keyboard.

Run: python3 tools/tests/test_fwtool68.py
"""
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import fwtool68  # noqa: E402


class FwTool68(unittest.TestCase):
    def test_selftest(self):
        fwtool68.selftest()


if __name__ == "__main__":
    unittest.main()

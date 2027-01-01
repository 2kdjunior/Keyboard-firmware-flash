"""tools/uf2pack.py refuses a bad magic, a short file, and a program linked for the wrong base.

Run: python3 tools/tests/test_uf2pack.py
"""
import struct
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import uf2pack  # noqa: E402


def soul_bin(base=0x08008000, size=64):
    data = bytearray(size)
    struct.pack_into("<II", data, 0, 0x20001000, (base + 9) | 1)
    return bytes(data)


class Uf2Pack(unittest.TestCase):
    def test_round_trip(self):
        packed = uf2pack.pack(soul_bin(), 0x08008000, 0x57755A57)
        got = uf2pack.read(packed)
        self.assertEqual(got["problems"], [])
        self.assertEqual(got["family"], 0x57755A57)
        self.assertEqual(got["start"], 0x08008000)

    def test_bad_magic(self):
        packed = bytearray(uf2pack.pack(soul_bin(), 0x08008000, 0x57755A57))
        packed[0] ^= 0xFF
        self.assertTrue(uf2pack.read(bytes(packed))["problems"])

    def test_short_file(self):
        self.assertTrue(uf2pack.read(b"short")["problems"])

    def test_wrong_base_refused(self):
        with tempfile.TemporaryDirectory() as d:
            src, out = Path(d) / "a.bin", Path(d) / "a.uf2"
            src.write_bytes(soul_bin(0x08008000))
            self.assertEqual(uf2pack.main(["pack", str(src), str(out), "--base", "0x08000000", "--family", "0x57755A57"]), 2)
            self.assertFalse(out.exists())


if __name__ == "__main__":
    unittest.main()

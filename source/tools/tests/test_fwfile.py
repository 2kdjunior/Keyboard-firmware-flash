"""tools/fwfile.py packs and refuses a MadLions updater file.

Run: python3 tools/tests/test_fwfile.py
"""
import struct
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import fwfile  # noqa: E402

SOUL = ROOT / "app" / "firmware" / "Soul68HE-v2.19.bin"


def image(base=0x08020000, size=2048):
    data = bytearray(b"\xff" * size)
    struct.pack_into("<II", data, 0, 0x20001000, (base + 9) | 1)
    return bytes(data)


class FwFile(unittest.TestCase):
    def test_pack_and_parse_round_trip(self):
        blob = fwfile.pack(image(), (0x373B, 0x105C), (0x373B, 0x2027), (2, 0x19))
        got = fwfile.parse(blob)
        self.assertEqual(got["app"], (0x373B, 0x105C))
        self.assertEqual(got["boot"], (0x373B, 0x2027))
        self.assertEqual(got["version"], "2.19")
        self.assertEqual(got["image"], image())

    def test_changed_byte_refused(self):
        blob = bytearray(fwfile.pack(image(), (0x373B, 0x105C), (0x373B, 0x2027), (2, 0x19)))
        blob[20] ^= 1
        with self.assertRaises(ValueError):
            fwfile.parse(bytes(blob))

    def test_short_file_refused(self):
        with self.assertRaises(ValueError):
            fwfile.parse(b"tiny")

    def test_shipped_soul_file_parses(self):
        got = fwfile.parse(SOUL.read_bytes())
        self.assertEqual(got["app"], (0x373B, 0x105C))
        self.assertEqual(got["boot"][1], 0x2027)
        fwfile.check_image(got["image"], 0x08020000, 0x60000)


if __name__ == "__main__":
    unittest.main()

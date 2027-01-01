"""tools/sparklink_pack.py wraps a program and refuses a damaged file.

Run: python3 tools/tests/test_sparklink.py
"""
import sys
import unittest
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import sparklink_pack as sl  # noqa: E402


class SparkLink(unittest.TestCase):
    def test_pack_and_parse_round_trip(self):
        program = b"SOUL" + bytes(range(64))
        packed = sl.pack(program, 0x12345678)
        info, errors = sl.parse(packed)
        self.assertEqual(errors, [])
        self.assertEqual(info["board"], 0x12345678)
        self.assertEqual(info["length"], len(program))
        self.assertEqual(packed[sl.HEADER:], program)
        self.assertEqual(info["crc"], zlib.crc32(program) & 0xFFFFFFFF)

    def test_changed_byte_refused(self):
        packed = bytearray(sl.pack(b"program-bytes", 1))
        packed[-1] ^= 1
        info, errors = sl.parse(bytes(packed))
        self.assertTrue(any("CRC-32" in e for e in errors), errors)
        self.assertIsNotNone(info)

    def test_short_file_refused(self):
        info, errors = sl.parse(b"short")
        self.assertIsNone(info)
        self.assertTrue(errors)

    def test_empty_program_refused(self):
        with self.assertRaises(SystemExit):
            sl.pack(b"", 1)


if __name__ == "__main__":
    unittest.main()

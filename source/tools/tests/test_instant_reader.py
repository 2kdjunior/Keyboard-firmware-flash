"""The committed Instant reader image matches the header the talker carries.

No ARM toolchain: this only checks reader.bin against reader_image.h and
INSTANT_READER_BUILD. Rebuilding the reader is a separate decision.

Run: python3 tools/tests/test_instant_reader.py
"""
import re
import struct
import unittest
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
READER = ROOT / "instant" / "reader"
BIN = READER / "reader.bin"
HEADER = READER / "reader_image.h"
BUILD_H = ROOT / "instant" / "common" / "instant_reader_build.h"


def define(text, name):
    m = re.search(rf"#define {name} (0x[0-9A-Fa-f]+|\d+)u?", text)
    if not m:
        raise AssertionError(f"{name} missing")
    return int(m.group(1), 0)


class InstantReader(unittest.TestCase):
    def test_bin_matches_header_and_build(self):
        raw = BIN.read_bytes()
        padded = raw + b"\xff" * (-len(raw) % 8)
        header = HEADER.read_text()
        build = define(header, "INSTANT_READER_IMAGE_BUILD")
        size = define(header, "INSTANT_READER_IMAGE_BYTES")
        crc = define(header, "INSTANT_READER_IMAGE_CRC32")
        talker = define(BUILD_H.read_text(), "INSTANT_READER_BUILD")
        magic, got_build = struct.unpack_from("<2I", padded, 0x1D8)
        self.assertEqual(magic, 0x31524953)
        self.assertEqual(got_build, build)
        self.assertEqual(build, talker)
        self.assertEqual(len(padded), size)
        self.assertEqual(zlib.crc32(padded) & 0xFFFFFFFF, crc)
        body = re.search(r"instant_reader_image\[[^\]]+\] = \{([^}]+)\}", header, re.S)
        self.assertIsNotNone(body)
        bytes_in_header = bytes(int(x, 16) for x in re.findall(r"0x([0-9A-Fa-f]{2})", body.group(1)))
        self.assertEqual(bytes_in_header, padded)


if __name__ == "__main__":
    unittest.main()

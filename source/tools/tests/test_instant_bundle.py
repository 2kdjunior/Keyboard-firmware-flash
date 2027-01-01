"""The bundled Soul Instant 68 talker matches app/instantbuild.mjs.

No ARM toolchain and no rebuild: this checks the committed .bin against the
header the program reads, and that the readers' program number is the one
in instant_reader_build.h.

Run: python3 tools/tests/test_instant_bundle.py
"""
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import bundle_instant as bi  # noqa: E402

BUILD_H = ROOT / "instant" / "common" / "instant_reader_build.h"
META = ROOT / "app" / "instantbuild.mjs"


class InstantBundle(unittest.TestCase):
    def test_bundled_talker_matches_instantbuild(self):
        text = META.read_text()
        version = re.search(r'version: "([\d.]+)"', text).group(1)
        size = int(re.search(r"size: (\d+)", text).group(1))
        crc = re.search(r'crc: "([0-9a-f]+)"', text).group(1)
        reader = int(re.search(r"readerBuild: (\d+)", text).group(1))
        name = re.search(r'file: "firmware/soul-instant/([^"]+)"', text).group(1)
        path = ROOT / "app" / "firmware" / "soul-instant" / name
        blob = path.read_bytes()
        length, got = bi.check(blob)
        self.assertEqual(len(blob), size)
        self.assertEqual(f"{got:08x}", crc)
        self.assertEqual(bi.reader_build(blob), reader)
        talker = int(re.search(r"#define INSTANT_READER_BUILD (\d+)", BUILD_H.read_text()).group(1))
        self.assertEqual(reader, talker)
        self.assertIn(f"Soul-Instant-68-v{version}.bin", name)
        self.assertGreater(length, 0)


if __name__ == "__main__":
    unittest.main()

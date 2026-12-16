"""tools/bytech_image.py against made-up BY files (no vendor bytes).

Run: python3 tools/tests/test_bytech_image.py
"""
import random
import struct
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import bytech_image as bi  # noqa: E402

TAG = b"KB" + bytes([0x11, 0, 0, 0, 0, 0x05])
TRAILER = 0x27FF1


def make_stock(size=0x28400, trailer=TRAILER, uuid0=0x11, extra_tags=(), vid=0x372E, pid=0x103E):
    """Laid out like a HERO 68 HE file; the 'code' is noise with no tag in it."""
    rnd = random.Random(5)
    b = bytearray(rnd.getrandbits(8) for _ in range(size))
    tag = b"KB" + bytes([uuid0]) + TAG[3:]
    b[0:8] = tag
    b[8:12] = struct.pack("<HH", vid, pid)
    b[0x3FF8:0x4000] = tag
    b[0x4000:0x4008] = tag
    b[0x8000:0x8008] = struct.pack("<II", 0x20020000, 0x08010201)
    b[trailer:trailer + 8] = tag
    for t in extra_tags:
        b[t:t + 8] = tag
    return bytes(b)


def make_soul(flags=bi.FLAG_OFFER | bi.FLAG_BOARD, size=0x10000, vendor=4, info=bi.BY_MAGIC, window=0x08040000):
    b = bytearray(size)
    b[0:8] = struct.pack("<II", 0x20020000, 0x080199B9)
    at = 0x188
    struct.pack_into("<IIII", b, at, bi.SOUL_MAGIC, size, 0, vendor)
    b[at + 16:at + 24] = info
    struct.pack_into("<II", b, at + 24, flags, window)
    for i in range(0x400, size, 4):
        struct.pack_into("<I", b, i, (i * 2654435761) & 0xFFFFFFFF)
    words = struct.unpack(f"<{size // 4}I", b)
    struct.pack_into("<I", b, at + 8, bi._crc(words, {at // 4 + 1, at // 4 + 2}))
    return bytes(b)


class Stock(unittest.TestCase):
    def test_parses(self):
        st = bi.parse_stock(make_stock())
        self.assertEqual((st["uuid"], st["vid"], st["pid"]), ("110000000005", 0x372E, 0x103E))
        self.assertEqual(st["trailer_addr"], 0x0802FFF1)

    def refused(self, data, text):
        with self.assertRaises(bi.BadImage) as e:
            bi.parse_stock(data)
        self.assertIn(text, str(e.exception))

    def test_refuses(self):
        s = make_stock()
        self.refused(s[:0x1F000], "bytes")
        self.refused(s + bytes(0x10000), "bytes")
        self.refused(b"XB" + s[2:], '"KB"')
        self.refused(make_stock(uuid0=0x13), "0x11 or 0x12")
        b = bytearray(s); b[0x3FF8] ^= 1
        self.refused(bytes(b), "0x3ff8")
        b = bytearray(s); b[0x4003] ^= 1
        self.refused(bytes(b), "0x4000")
        b = bytearray(s); b[0x8000:0x8004] = struct.pack("<I", 0x08000000)
        self.refused(bytes(b), "stack pointer")
        b = bytearray(s); b[0x8004:0x8008] = struct.pack("<I", 0x08000201)
        self.refused(bytes(b), "reset vector")
        b = bytearray(s); b[0x8004:0x8008] = struct.pack("<I", 0x08010200)
        self.refused(bytes(b), "reset vector")
        b = bytearray(s); b[TRAILER] = 0
        self.refused(bytes(b), "0 times")
        self.refused(make_stock(extra_tags=(0x12000,)), "2 times")
        self.refused(make_stock(trailer=0x10000), "outside")

    def test_twelve_uuid(self):
        self.assertEqual(bi.parse_stock(make_stock(uuid0=0x12))["uuid"][:2], "12")


class Soul(unittest.TestCase):
    def test_parses(self):
        so = bi.parse_soul(make_soul())
        self.assertTrue(so["offer"] and so["board"] and not so["hs_phy"])

    def test_refuses(self):
        s = make_soul()
        for data, text in (
            (s[:0x200], "bytes"), (s + b"\0", "bytes"),
            (make_soul(vendor=1), "vendor 4"),
            (s[:0x1000] + bytes([s[0x1000] ^ 1]) + s[0x1001:], "CRC"),
            (make_soul(info=b"SOULBY02"), "SOULBY01"),
            (make_soul(window=0x08030000), "window end"),
        ):
            with self.assertRaises(bi.BadImage) as e:
                bi.parse_soul(data)
            self.assertIn(text, str(e.exception))

    def test_real_build(self):
        raw = ROOT / "build" / "soul-bytech" / "raw.bin"
        if not raw.exists():
            self.skipTest("no build/soul-bytech/raw.bin")
        so = bi.parse_soul(raw.read_bytes())
        self.assertFalse(so["offer"], "a BY build was marked offerable")


class Wrap(unittest.TestCase):
    def test_wraps(self):
        stock, soul = make_stock(), make_soul()
        out, man = bi.wrap(stock, soul)
        self.assertEqual(len(out), len(stock))
        self.assertEqual(out[:0x8000], stock[:0x8000])
        self.assertEqual(out[0x8000:0x8000 + len(soul)], soul)
        self.assertEqual(set(out[0x8000 + len(soul):TRAILER]), {0xFF})
        self.assertEqual(out[TRAILER:], stock[TRAILER:])
        self.assertEqual((man["uuid"], man["trailer"], man["research"]), ("110000000005", "0x0802fff1", False))

    def test_research_refused_without_flag(self):
        for flags, text in ((bi.FLAG_BOARD, "research-only"), (bi.FLAG_OFFER, "no pin map")):
            with self.assertRaises(bi.BadImage) as e:
                bi.wrap(make_stock(), make_soul(flags=flags))
            self.assertIn(text, str(e.exception))
        out, man = bi.wrap(make_stock(), make_soul(flags=0), research=True)
        self.assertTrue(man["research"])

    def test_too_big(self):
        with self.assertRaises(bi.BadImage) as e:
            bi.wrap(make_stock(), make_soul(size=0x1FFF0 - 8))
        self.assertIn("too close", str(e.exception))
        bi.wrap(make_stock(), make_soul(size=0x1FFE0 - 4 * 4))   # fits with the margin

    def test_soul_bytes_holding_the_tag(self):
        # Soul's own bytes may not contain the tag past its end (the firmware
        # looks from the end of Soul), but a file whose resources after the
        # trailer repeat it is refused by the stock parse
        with self.assertRaises(bi.BadImage):
            bi.wrap(make_stock(extra_tags=(0x28100,)), make_soul())

    def test_cli(self):
        import io
        import tempfile
        from contextlib import redirect_stderr, redirect_stdout
        with tempfile.TemporaryDirectory() as d, redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            d = Path(d)
            (d / "s.bin").write_bytes(make_stock())
            (d / "r.bin").write_bytes(make_soul(flags=0))
            self.assertEqual(bi.main(["wrap", str(d / "s.bin"), str(d / "r.bin"), "-o", str(d / "o.bin")]), 1)
            self.assertFalse((d / "o.bin").exists())
            self.assertEqual(bi.main(["wrap", str(d / "s.bin"), str(d / "r.bin"), "-o", str(d / "o.bin"),
                                      "--research"]), 0)
            self.assertTrue((d / "o.json").exists())
            self.assertEqual(bi.main(["info", str(d / "s.bin")]), 0)
            self.assertEqual(bi.main(["info", str(d / "r.bin")]), 1)


if __name__ == "__main__":
    unittest.main()

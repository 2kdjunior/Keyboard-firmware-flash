"""tools/bytech_scanmap.py against a made-up BY app image (no vendor bytes).

Run: python3 tools/tests/test_bytech_scanmap.py
Optional: BYTECH_EXCERPT=<OpenAula rgbFirmware0320.json> also reads the public
HERO 68 HE excerpt and checks what is known about it (docs/BYTECH.md).
"""
import json
import os
import struct
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import bytech_scanmap as sm  # noqa: E402

BASE = 0x08010000
TABLE = 0x1800


def made_up(table_len=108, port=0x40020800):
    b = bytearray(0x2000)
    struct.pack_into("<II", b, 0, 0x20020000, BASE + 0x201)
    # chain: orr/bic r9 with 0x4000 / 0x2000 / 0x8000 / 0xA000 (32-bit Thumb ORR/BIC immediate)
    code = [(0xF449, 0x4980), (0xF429, 0x4980), (0xF449, 0x5900), (0xF429, 0x5900),
            (0xF449, 0x4900), (0xF429, 0x4920)]
    for i, (h1, h2) in enumerate(code):
        struct.pack_into("<HH", b, 0x200 + 4 * i, h1, h2)
    # scan settings block: SQR words, then ADC1 base and the chain's port
    for i, w in enumerate([0x0C4318C6, 0x0C621084, 0x04710842, 0x04239CE7, 0x10541508, 0x108294A5,
                           0x0691A463, 0x0634A529, 0x02108421, 0x02108421, 0x40012000, port]):
        struct.pack_into("<I", b, 0x400 + 4 * i, w)
    # lookup loop: ldr r2,[pc,#16]; movs r0,#0; nop; ldrh.w r3,[r2,r0,lsl #1]; cmp r3,r1; ...; cmp r0,#108
    at = 0x600
    for i, h in enumerate([0x4A04, 0x2000, 0xBF00, 0xF832, 0x3010, 0x428B, 0x286C]):
        struct.pack_into("<H", b, at + 2 * i, h)
    struct.pack_into("<I", b, ((at + 4) & ~3) + 16, BASE + TABLE)
    keys = [0, 1, 28, 42, 55, 67, 0, 15, 29, 43, 56, 68]
    keys += [0] * (108 - len(keys))
    for i, k in enumerate(keys[:table_len]):
        struct.pack_into("<H", b, TABLE + 2 * i, k)
    return bytes(b[:TABLE + 2 * table_len])


class ScanMap(unittest.TestCase):
    def test_finds_all_three(self):
        r = sm.scan(made_up(), BASE)
        c = r["column_chain"]
        self.assertEqual((c["data"], c["clock"], c["latch"], c["port"]), ("PC14", "PC13", "PC15", "GPIOC"))
        s = r["sensor_lines"]
        self.assertEqual(s["pairs"], [(4, 6), (7, 2), (5, 8), (9, 3)])
        self.assertEqual(s["single"], [1])
        self.assertEqual(s["pins"], ["PA1", "PA2", "PA3", "PA4", "PA5", "PA6", "PA7", "PB0", "PB1"])
        k = r["key_table"]
        self.assertTrue(k["complete"])
        self.assertEqual(k["table_at"], hex(BASE + TABLE))
        first = [(e["column"], e["line"], e["key"]) for e in k["slots"][:7]]
        self.assertEqual(first, [(0, 1, "Esc"), (0, 2, "Tab"), (0, 3, "CapsLock"), (0, 4, "LShift"),
                                 (0, 5, "LCtrl"), (1, 1, "1"), (1, 2, "Q")])

    def test_cut_table_and_other_port(self):
        r = sm.scan(made_up(table_len=9, port=0x40020400), BASE)
        self.assertFalse(r["key_table"]["complete"])
        self.assertEqual(r["key_table"]["entries_read"], 9)
        self.assertEqual(r["column_chain"]["data"], "PB14")
        self.assertIn("cut off", sm.text(r))

    def test_noise_finds_nothing(self):
        import random
        rnd = random.Random(3)
        b = bytes(rnd.getrandbits(8) for _ in range(0x4000))
        r = sm.scan(b, BASE)
        self.assertIsNone(r["column_chain"])
        self.assertEqual(r["sensor_lines"]["pairs"], [])

    def test_load_forms(self):
        img = made_up()
        with tempfile.TemporaryDirectory() as d:
            app = Path(d) / "app.bin"
            app.write_bytes(img)
            self.assertEqual(sm.load(app, None)[1], BASE)
            upd = Path(d) / "fw.bin"
            upd.write_bytes(b"KB" + bytes(0x7FFE) + img)
            self.assertEqual(sm.load(upd, None)[1], 0x08008000)
            js = Path(d) / "x.json"
            import base64
            js.write_text(json.dumps({"rom": base64.b64encode(img).decode(), "romBase": BASE}))
            self.assertEqual(sm.load(js, None), (img, BASE))
            bad = Path(d) / "bad.bin"
            bad.write_bytes(bytes(64))
            self.assertEqual(sm.main([str(bad)]), 2)

    @unittest.skipUnless(os.environ.get("BYTECH_EXCERPT"), "set BYTECH_EXCERPT to the public HERO 68 HE excerpt")
    def test_public_excerpt(self):
        code, base = sm.load(Path(os.environ["BYTECH_EXCERPT"]), None)
        r = sm.scan(code, base)
        self.assertEqual(r["column_chain"]["port"], "GPIOC")
        self.assertEqual(r["sensor_lines"]["pairs"], [(4, 6), (7, 2), (5, 8), (9, 3)])
        self.assertEqual(r["key_table"]["table_at"], "0x8029b9e")
        self.assertEqual(r["key_table"]["entries_read"], 9)


if __name__ == "__main__":
    unittest.main()

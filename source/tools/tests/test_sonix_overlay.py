"""tools/sonix_overlay.py and the compiled Soul overlay, run in an ARM emulator.

No AULA bytes are used: a made-up "stand-in" image is laid out like the real
MINI 60 HE PRO v1.53 at the addresses the recipe uses (vector table, end mark,
key table, the main-loop `bl 0x6090`, an empty cave). The stock functions the
overlay calls (0x6090, the event builder 0x11CEC) are emulator hooks that
record what they are given. Then the overlay's main-loop hook is run pass by
pass with keys held and let go, and every synthetic key event is checked
against Soul's own Quick Stop / Multi-tap rules.

Run: python3 tools/tests/test_sonix_overlay.py   (needs: pip install unicorn;
     arm-none-eabi-gcc for the build test)
"""
import hashlib
import struct
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import sonix_overlay as so  # noqa: E402

from unicorn import Uc, UC_ARCH_ARM, UC_MODE_THUMB, UC_MODE_MCLASS, UC_HOOK_CODE, UC_HOOK_MEM_WRITE, UC_HOOK_MEM_READ  # noqa: E402
from unicorn import arm_const as A  # noqa: E402

REAL = so.RECIPES[0]
# where the stand-in puts the keys the tests use (made up)
IDX = {"a": 11, "d": 27, "w": 20, "s": 19, "esc": 2, "f": 35, "lshift": 4, "space": 53, "rshift": 108}

TIMER, HELD, EV_KEY, EV_DOWN = 0x20000480, 0x20003512, 0x20000080, 0x20000084
STATE = 0x20007580
LOOP_SITE, LOOP_NEXT = REAL["hook"]["at"], REAL["hook"]["at"] + 4
SENTINEL = [0x11111111, 0x22222222, 0x33333333, 0x44444444]


def make_standin():
    img = bytearray(so.IMAGE_SIZE)
    struct.pack_into("<II", img, 0, REAL["sp"], REAL["reset"])
    img[so.FOOTER_AT:so.FOOTER_AT + 4] = so.FOOTER
    at = REAL["hook"]["at"]
    img[at:at + 4] = so.encode_bl(at, REAL["hook"]["stockTarget"])
    dm = REAL["defaultMap"]["at"]
    for k, i in IDX.items():
        img[dm + i] = so.HID[k]
    # some code-looking noise outside the cave so "only these bytes changed" means something
    for o in range(0x300, 0x13000, 7):
        img[o] = (o * 31) & 0xFF
    for i in IDX.values():   # keep the key table as set above
        img[dm + i] = so.HID[[k for k, v in IDX.items() if v == i][0]]
    img[at:at + 4] = so.encode_bl(at, REAL["hook"]["stockTarget"])
    # the two stock functions the overlay reaches: plain `bx lr` here, the
    # emulator hooks look at the registers and memory when they run
    for f in (REAL["hook"]["stockTarget"], 0x11CEC):
        img[f:f + 2] = b"\x70\x47"
    return bytes(img)


def standin_recipe(img):
    r = dict(REAL)
    r["id"] = "test-standin"
    r["sha256"] = hashlib.sha256(img).hexdigest()
    return r


class Board:
    """The patched image in the emulator, one main-loop pass at a time."""

    def __init__(self, image):
        self.uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        self.uc.mem_map(0, 0x80000)
        self.uc.mem_write(0, image)
        self.uc.mem_map(0x20000000, 0x8000)
        self.events, self.calls, self.bad = [], 0, []
        self.held = set()
        self.uc.hook_add(UC_HOOK_CODE, self._stub, begin=0x6090, end=0x6090)
        self.uc.hook_add(UC_HOOK_CODE, self._emit, begin=0x11CEC, end=0x11CEC)
        self.uc.hook_add(UC_HOOK_MEM_WRITE, self._write)
        self.uc.hook_add(UC_HOOK_MEM_READ, self._read)
        self.sp = 0x20007000

    def _stub(self, uc, addr, size, _):
        regs = [uc.reg_read(r) for r in (A.UC_ARM_REG_R0, A.UC_ARM_REG_R1, A.UC_ARM_REG_R2, A.UC_ARM_REG_R3)]
        if regs != SENTINEL:
            self.bad.append(f"0x6090 called with r0-r3 {regs}")
        if uc.reg_read(A.UC_ARM_REG_SP) & 7:
            self.bad.append("stack not 8-byte aligned at the stock call")
        self.calls += 1
        uc.reg_write(A.UC_ARM_REG_R0, 0xC0FFEE)

    def _emit(self, uc, addr, size, _):
        if not uc.reg_read(A.UC_ARM_REG_PRIMASK) & 1:
            self.bad.append("event builder called with interrupts on")
        k = uc.mem_read(EV_KEY, 1)[0]
        d = uc.mem_read(EV_DOWN, 1)[0]
        self.events.append((self.now, k, d))

    def _write(self, uc, access, addr, size, value, _):
        ok = (self.sp - 0x100 <= addr < self.sp) or (STATE <= addr < 0x20007780) or addr in (EV_KEY, EV_DOWN)
        if not ok:
            self.bad.append(f"write to 0x{addr:08X}")

    def _read(self, uc, access, addr, size, value, _):
        ok = (addr < 0x80000 or self.sp - 0x100 <= addr < self.sp or STATE <= addr < 0x20007780
              or addr == TIMER or HELD <= addr < HELD + 16 or addr in (EV_KEY, EV_DOWN))
        if not ok:
            self.bad.append(f"read of 0x{addr:08X}")

    def tick(self, now):
        self.now = now
        uc = self.uc
        uc.mem_write(TIMER, struct.pack("<I", now))
        bm = bytearray(16)
        for k in self.held:
            bm[IDX[k] >> 3] |= 1 << (IDX[k] & 7)
        uc.mem_write(HELD, bytes(bm))
        for r, v in zip((A.UC_ARM_REG_R0, A.UC_ARM_REG_R1, A.UC_ARM_REG_R2, A.UC_ARM_REG_R3), SENTINEL):
            uc.reg_write(r, v)
        uc.reg_write(A.UC_ARM_REG_SP, self.sp)
        uc.reg_write(A.UC_ARM_REG_LR, 0xFFFFFFFF)
        uc.emu_start(LOOP_SITE | 1, LOOP_NEXT, count=20000)
        if uc.reg_read(A.UC_ARM_REG_PC) != LOOP_NEXT:
            self.bad.append(f"did not come back to the main loop (pc 0x{uc.reg_read(A.UC_ARM_REG_PC):X})")
        if uc.reg_read(A.UC_ARM_REG_R0) != 0xC0FFEE:
            self.bad.append("stock return value lost")
        if uc.reg_read(A.UC_ARM_REG_SP) != self.sp:
            self.bad.append("stack not balanced")

    def run(self, t0, t1, step=1):
        for t in range(t0, t1, step):
            self.tick(t)

    def ev(self, since=0):
        return [(t, k, d) for (t, k, d) in self.events if t >= since]


KC = so.HID


class OverlayEmu(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ov = so.load_overlay()
        cls.stock = make_standin()
        cls.recipes = [standin_recipe(cls.stock)]

    def board(self, **cfg):
        args = {"qstop": [("a", "d"), ("w", "s")], "qstop_ms": 40, "multi": [], "bypass": "esc"}
        args.update(cfg)
        img, rep = so.patch(self.stock, self.ov, args, recipes=self.recipes)
        self.assertLessEqual(rep["changedBytes"], self.ov["size"] + 4)
        return Board(img)

    def tearDown(self):
        pass

    def clean(self, b):
        self.assertEqual(b.bad, [], "\n".join(b.bad[:10]))

    def test_nothing_held_no_events_and_stock_call_every_pass(self):
        b = self.board()
        b.run(0, 300)
        self.assertEqual(b.events, [])
        self.assertEqual(b.calls, 300)
        self.clean(b)

    def test_quick_stop_taps_the_other_key(self):
        b = self.board()
        b.run(0, 2100, 10)            # past the bypass window
        b.held = {"a"}
        b.run(2100, 2300)
        b.held = set()
        b.run(2300, 2400)
        self.assertEqual(b.ev(), [(2300, KC["d"], 1), (2340, KC["d"], 0)])
        self.clean(b)

    def test_quick_stop_needs_80ms_hold_and_other_key_up(self):
        b = self.board()
        b.run(0, 2100, 10)
        b.held = {"a"}
        b.run(2100, 2150)             # 50 ms only
        b.held = set()
        b.run(2150, 2250)
        b.held = {"w", "s"}
        b.run(2250, 2400)
        b.held = {"s"}                # w let go while s is down: no stop
        b.run(2400, 2500)
        self.assertEqual(b.events, [])
        self.clean(b)

    def test_quick_stop_ends_when_key_comes_back_and_keeps_a_really_held_key(self):
        b = self.board()
        b.run(0, 2100, 10)
        b.held = {"a"}
        b.run(2100, 2200)
        b.held = set()
        b.run(2200, 2210)
        b.held = {"a"}               # A again: the D tap ends at once
        b.run(2210, 2215)
        self.assertEqual(b.ev(), [(2200, KC["d"], 1), (2210, KC["d"], 0)])
        b.events.clear()
        b.held = {"d"}               # long D, let go -> A tapped
        b.run(2215, 2400)
        b.held = set()
        b.run(2400, 2405)
        b.held = {"a"}               # now really holding A when the tap ends: no up sent
        b.run(2405, 2500)
        self.assertEqual(b.ev(), [(2400, KC["a"], 1)])
        self.clean(b)

    def test_multi_tap(self):
        b = self.board(qstop=[], multi=[("f", 3, 20)])
        b.run(0, 2100, 10)
        b.held = {"f"}
        b.run(2100, 2300)
        self.assertEqual(b.ev(), [(2120, KC["f"], 0), (2140, KC["f"], 1), (2160, KC["f"], 0), (2180, KC["f"], 1)])
        b.events.clear()
        b.held = set()
        b.run(2300, 2310)
        self.assertEqual(b.events, [])   # the stock firmware sends the real release
        # let go during the taps: it ends as the key really is (up)
        b.held = {"f"}
        b.run(2310, 2335)
        b.held = set()
        b.run(2335, 2500)
        ev = b.ev(2310)
        self.assertEqual(ev[-1][1:], (KC["f"], 0))
        self.assertEqual(len(ev), 5)     # 4 changes, then the final up
        self.clean(b)

    def test_key_held_at_start_needs_a_new_press(self):
        b = self.board(qstop=[], multi=[("f", 3, 20)], bypass=None)
        b.held = {"f"}
        b.run(0, 200)
        self.assertEqual(b.events, [])
        self.clean(b)

    def test_bypass_key_at_plug_in_turns_it_off(self):
        b = self.board(multi=[("f", 2, 10)])
        b.held = {"esc"}
        b.run(0, 500, 10)
        b.held = set()
        b.run(500, 2100, 10)
        b.held = {"a"}
        b.run(2100, 2300)
        b.held = {"f"}
        b.run(2300, 2400)
        b.held = set()
        b.run(2400, 2500)
        self.assertEqual(b.events, [])
        self.assertEqual(b.calls, 50 + 160 + 400)
        self.clean(b)

    def test_esc_after_the_window_is_just_a_key(self):
        b = self.board()
        b.run(0, 2100, 10)
        b.held = {"esc"}
        b.run(2100, 2200)
        b.held = {"a"}
        b.run(2200, 2400)
        b.held = set()
        b.run(2400, 2450)
        self.assertEqual(b.ev(), [(2400, KC["d"], 1), (2440, KC["d"], 0)])
        self.clean(b)

    def test_restart_lets_go_of_a_tap_in_flight(self):
        b = self.board()
        b.run(0, 2100, 10)
        b.held = {"a"}
        b.run(2100, 2200)
        b.held = set()
        b.run(2200, 2205)
        b.tick(3)                    # timer went back: a restart
        self.assertEqual(b.events, [(2200, KC["d"], 1), (3, KC["d"], 0)])
        self.clean(b)

    def test_all_off_is_transparent(self):
        b = self.board(qstop=[], multi=[], bypass=None)
        b.held = {"a"}
        b.run(0, 300)
        b.held = set()
        b.run(300, 400)
        self.assertEqual(b.events, [])
        self.assertEqual(b.calls, 400)
        self.clean(b)


class Builder(unittest.TestCase):
    def setUp(self):
        self.ov = so.load_overlay()
        self.stock = make_standin()
        self.rec = [standin_recipe(self.stock)]

    def test_only_hook_and_cave_change(self):
        img, rep = so.patch(self.stock, self.ov, {"qstop": [("a", "d")]}, recipes=self.rec)
        diff = [i for i in range(len(img)) if img[i] != self.stock[i]]
        cave = REAL["cave"][0]
        self.assertTrue(all(REAL["hook"]["at"] <= i < REAL["hook"]["at"] + 4 or cave <= i < cave + self.ov["size"] for i in diff))
        self.assertEqual(rep["identicalBytes"], so.IMAGE_SIZE - len(diff))
        self.assertEqual(img[:0x100], self.stock[:0x100])
        self.assertEqual(img[so.FOOTER_AT:], so.FOOTER)
        self.assertEqual(so.decode_bl(REAL["hook"]["at"], img[REAL["hook"]["at"]:REAL["hook"]["at"] + 4]), self.ov["entry"])
        self.assertEqual(rep["checksum16"], so.checksum16(img))

    def test_refusals(self):
        R = so.Refused
        with self.assertRaises(R):   # unknown image
            so.patch(self.stock[:-1] + b"\x00", self.ov, {})
        bad = bytearray(self.stock)
        bad[REAL["cave"][0] + 100] = 1
        with self.assertRaises(R):
            so.patch(bytes(bad), self.ov, {}, recipes=[standin_recipe(bytes(bad))])
        bad = bytearray(self.stock)
        bad[REAL["hook"]["at"]] ^= 1
        with self.assertRaises(R):
            so.patch(bytes(bad), self.ov, {}, recipes=[standin_recipe(bytes(bad))])
        bad = bytearray(self.stock)
        bad[REAL["defaultMap"]["at"] + 11] = 0x05
        with self.assertRaises(R):
            so.patch(bytes(bad), self.ov, {}, recipes=[standin_recipe(bytes(bad))])
        with self.assertRaises(R):   # key not on the keyboard
            so.patch(self.stock, self.ov, {"qstop": [("a", "z")]}, recipes=self.rec)
        bad = bytearray(self.stock)
        bad[so.FOOTER_AT] = 0
        with self.assertRaises(R):
            so.check_image(bytes(bad))
        with self.assertRaises(R):
            so.check_image(self.stock[:0x7D000])
        img, _ = so.patch(self.stock, self.ov, {}, recipes=self.rec)
        img = bytearray(img)
        img[0x500] ^= 0xFF
        with self.assertRaises(R):
            so.check_patched(self.stock, bytes(img), self.ov, self.rec[0])

    def test_bl_round_trip(self):
        for frm, to in ((0x13FEC, 0x6090), (0x13FEC, 0x17240), (0x100, 0x7D000)):
            self.assertEqual(so.decode_bl(frm, so.encode_bl(frm, to)), to)

    def test_pe_extract(self):
        exe = make_pe({4000: self.stock, 4001: b"PK\x03\x04zip"})
        self.assertEqual(so.pe_rcdata(exe), self.stock)
        with self.assertRaises(so.Refused):
            so.pe_rcdata(make_pe({4001: b"x"}))

    def test_build_is_reproducible(self):
        import shutil, tempfile
        if not (shutil.which("arm-none-eabi-gcc") or so.TOOLCHAIN.exists()):
            self.skipTest("no compiler")
        with tempfile.TemporaryDirectory() as td:
            o = so.build(Path(td) / "o.json")
        self.assertEqual(o["sha256"], self.ov["sha256"], "app/firmware/sonix/soul-sonix-overlay.json is stale: run build")


def make_pe(resources):
    """A tiny PE32 with one .rsrc section holding RT_RCDATA entries {id: bytes}."""
    ids = sorted(resources)
    # resource tree: root(1 type) -> type 10 dir(n ids) -> each id dir(1 lang) -> data entry
    n = len(ids)
    root = 0
    tdir = 16 + 8
    lang_dirs = tdir + 16 + 8 * n
    data_entries = lang_dirs + n * (16 + 8)
    data_start = data_entries + n * 16
    rs = bytearray(data_start)
    struct.pack_into("<IIHHHH", rs, root, 0, 0, 0, 0, 0, 1)
    struct.pack_into("<II", rs, root + 16, 10, 0x80000000 | tdir)
    struct.pack_into("<IIHHHH", rs, tdir, 0, 0, 0, 0, 0, n)
    payload = bytearray()
    RVA = 0x1000
    for k, i in enumerate(ids):
        ld = lang_dirs + k * 24
        struct.pack_into("<II", rs, tdir + 16 + 8 * k, i, 0x80000000 | ld)
        struct.pack_into("<IIHHHH", rs, ld, 0, 0, 0, 0, 0, 1)
        de = data_entries + 16 * k
        struct.pack_into("<II", rs, ld + 16, 1033, de)
        off = data_start + len(payload)
        struct.pack_into("<IIII", rs, de, RVA + off, len(resources[i]), 0, 0)
        payload += resources[i] + b"\0" * (-len(resources[i]) % 4)
    rs += payload
    pe = 0x80
    hdr = bytearray(0x200)
    hdr[0:2] = b"MZ"
    struct.pack_into("<I", hdr, 0x3C, pe)
    hdr[pe:pe + 4] = b"PE\0\0"
    struct.pack_into("<HHIIIHH", hdr, pe + 4, 0x14C, 1, 0, 0, 0, 224, 0x102)
    opt = pe + 24
    struct.pack_into("<H", hdr, opt, 0x10B)
    struct.pack_into("<II", hdr, opt + 96 + 16, RVA, len(rs))
    sec = opt + 224
    hdr[sec:sec + 8] = b".rsrc\0\0\0"
    struct.pack_into("<IIII", hdr, sec + 8, len(rs), RVA, len(rs), 0x200)
    return bytes(hdr) + bytes(rs)


if __name__ == "__main__":
    unittest.main(verbosity=2)

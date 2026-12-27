"""tools/sonix_overlay.py and the compiled Soul overlay, run in an ARM emulator.

No AULA bytes are used: a made-up "stand-in" image is laid out like the real
MINI 60 HE PRO v1.53 at the addresses the recipe uses (vector table, end mark,
key table, the main-loop `bl 0x6090`, an empty cave), and the same for every
other recipe (MINI 60 HE MAX V1.52). The stock functions the
overlay calls (0x6090, the event builder 0x11CEC) are emulator hooks that
record what they are given. Then the overlay's main-loop hook is run pass by
pass with keys held and let go, and every synthetic key event is checked
against Soul's own Quick Stop / Multi-tap rules.

With SONIX_STOCK_MAX152=<path of the real V1.52 image> it also runs the
overlay on AULA's real V1.52 bytes with the stock event builder executing.

Run: python3 tools/tests/test_sonix_overlay.py   (needs: pip install unicorn;
     arm-none-eabi-gcc for the build test)
"""
import hashlib
import os
import struct
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import sonix_overlay as so  # noqa: E402

from unicorn import Uc, UC_ARCH_ARM, UC_MODE_THUMB, UC_MODE_MCLASS, UC_HOOK_CODE, UC_HOOK_MEM_WRITE, UC_HOOK_MEM_READ  # noqa: E402
from unicorn import arm_const as A  # noqa: E402

# The recipes as the app ships them (each with its own overlay build).
OV_FILE = so.load_overlay()
RECIPES = {r["id"]: r for r in OV_FILE["recipes"]}
REAL = RECIPES["aula-mini60hepro-v1.53"]
# where the stand-in puts the keys the tests use (made up)
IDX = {"a": 11, "d": 27, "w": 20, "s": 19, "esc": 2, "f": 35, "lshift": 4, "space": 53, "rshift": 108}
SENTINEL = [0x11111111, 0x22222222, 0x33333333, 0x44444444]


def make_standin(R=REAL):
    img = bytearray(so.IMAGE_SIZE)
    struct.pack_into("<II", img, 0, R["sp"], R["reset"])
    img[so.FOOTER_AT:so.FOOTER_AT + 4] = so.FOOTER
    at = R["hook"]["at"]
    dm = R["defaultMap"]["at"]
    cave = R["cave"][0]
    # some code-looking noise outside the cave so "only these bytes changed" means something
    for o in range(0x300, 0x13000, 7):
        if not cave <= o < cave + R["cave"][1]:
            img[o] = (o * 31) & 0xFF
    for k, i in IDX.items():   # the key table
        img[dm + i] = so.HID[k]
    img[at:at + 4] = so.encode_bl(at, R["hook"]["stockTarget"])
    # the two stock functions the overlay reaches: plain `bx lr` here, the
    # emulator hooks look at the registers and memory when they run
    for f in (R["hook"]["stockTarget"], R["stock"]["emit"]):
        img[f:f + 2] = b"\x70\x47"
    return bytes(img)


def standin_recipe(img, R=REAL):
    r = dict(R)
    r["id"] = "test-standin"
    r["sha256"] = hashlib.sha256(img).hexdigest()
    return r


class Board:
    """The patched image in the emulator, one main-loop pass at a time.
    real=True: the stock event builder really runs (only the stock main-loop
    call is replaced by a hook)."""

    def __init__(self, image, R=REAL, real=False):
        st = R["stock"]
        self.TIMER, self.HELD, self.EV_KEY, self.EV_DOWN = st["timer"], st["held"], st["eventKey"], st["eventDown"]
        self.STATE, self.STATE_END = R["ram"]["state"]
        self.LOOP_SITE, self.LOOP_NEXT = R["hook"]["at"], R["hook"]["at"] + 4
        self.STOCK, self.EMIT = R["hook"]["stockTarget"], st["emit"]
        self.real = real
        self.uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        self.uc.mem_map(0, 0x80000)
        self.uc.mem_write(0, image)
        self.uc.mem_map(0x20000000, 0x8000)
        self.events, self.calls, self.bad = [], 0, []
        self.held = set()
        self.in_emit = False
        self.uc.hook_add(UC_HOOK_CODE, self._stub, begin=self.STOCK, end=self.STOCK)
        self.uc.hook_add(UC_HOOK_CODE, self._emit, begin=self.EMIT, end=self.EMIT)
        if not real:
            self.uc.hook_add(UC_HOOK_MEM_WRITE, self._write)
            self.uc.hook_add(UC_HOOK_MEM_READ, self._read)
        self.sp = 0x20007000

    def _stub(self, uc, addr, size, _):
        regs = [uc.reg_read(r) for r in (A.UC_ARM_REG_R0, A.UC_ARM_REG_R1, A.UC_ARM_REG_R2, A.UC_ARM_REG_R3)]
        if regs != SENTINEL:
            self.bad.append(f"0x{self.STOCK:X} called with r0-r3 {regs}")
        if uc.reg_read(A.UC_ARM_REG_SP) & 7:
            self.bad.append("stack not 8-byte aligned at the stock call")
        self.calls += 1
        uc.reg_write(A.UC_ARM_REG_R0, 0xC0FFEE)
        if self.real:   # return from the stock call without running it
            uc.reg_write(A.UC_ARM_REG_PC, uc.reg_read(A.UC_ARM_REG_LR))

    def _emit(self, uc, addr, size, _):
        if not uc.reg_read(A.UC_ARM_REG_PRIMASK) & 1:
            self.bad.append("event builder called with interrupts on")
        k = uc.mem_read(self.EV_KEY, 1)[0]
        d = uc.mem_read(self.EV_DOWN, 1)[0]
        self.events.append((self.now, k, d))

    def _write(self, uc, access, addr, size, value, _):
        ok = (self.sp - 0x100 <= addr < self.sp) or (self.STATE <= addr < self.STATE_END) or addr in (self.EV_KEY, self.EV_DOWN)
        if not ok:
            self.bad.append(f"write to 0x{addr:08X}")

    def _read(self, uc, access, addr, size, value, _):
        ok = (addr < 0x80000 or self.sp - 0x100 <= addr < self.sp or self.STATE <= addr < self.STATE_END
              or addr == self.TIMER or self.HELD <= addr < self.HELD + 16 or addr in (self.EV_KEY, self.EV_DOWN))
        if not ok:
            self.bad.append(f"read of 0x{addr:08X}")

    def tick(self, now):
        self.now = now
        uc = self.uc
        uc.mem_write(self.TIMER, struct.pack("<I", now))
        bm = bytearray(16)
        for k in self.held:
            bm[self.idx[k] >> 3] |= 1 << (self.idx[k] & 7)
        uc.mem_write(self.HELD, bytes(bm))
        for r, v in zip((A.UC_ARM_REG_R0, A.UC_ARM_REG_R1, A.UC_ARM_REG_R2, A.UC_ARM_REG_R3), SENTINEL):
            uc.reg_write(r, v)
        uc.reg_write(A.UC_ARM_REG_SP, self.sp)
        uc.reg_write(A.UC_ARM_REG_LR, 0xFFFFFFFF)
        uc.emu_start(self.LOOP_SITE | 1, self.LOOP_NEXT, count=20000)
        if uc.reg_read(A.UC_ARM_REG_PC) != self.LOOP_NEXT:
            self.bad.append(f"did not come back to the main loop (pc 0x{uc.reg_read(A.UC_ARM_REG_PC):X})")
        if uc.reg_read(A.UC_ARM_REG_R0) != 0xC0FFEE:
            self.bad.append("stock return value lost")
        if uc.reg_read(A.UC_ARM_REG_SP) != self.sp:
            self.bad.append("stack not balanced")

    idx = IDX

    def run(self, t0, t1, step=1):
        for t in range(t0, t1, step):
            self.tick(t)

    def ev(self, since=0):
        return [(t, k, d) for (t, k, d) in self.events if t >= since]


KC = so.HID


class OverlayEmu(unittest.TestCase):
    RID = "aula-mini60hepro-v1.53"

    @classmethod
    def setUpClass(cls):
        cls.R = RECIPES[cls.RID]
        cls.ov = so.load_overlay()
        cls.stock = make_standin(cls.R)
        cls.recipes = [standin_recipe(cls.stock, cls.R)]

    def board(self, **cfg):
        args = {"qstop": [("a", "d"), ("w", "s")], "qstop_ms": 40, "multi": [], "bypass": "esc"}
        args.update(cfg)
        img, rep = so.patch(self.stock, self.ov, args, recipes=self.recipes)
        self.assertLessEqual(rep["changedBytes"], self.R["overlay"]["size"] + 4)
        return Board(img, self.R)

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


class OverlayEmuMax(OverlayEmu):
    """The same behaviour checks with the MINI 60 HE MAX V1.52 recipe: its own
    cave (0x19000), main-loop call (0x6BCC), event builder (0x127E0), timer,
    held-key table and RAM."""
    RID = "aula-mini60hemax-v1.52"


# The real AULA image is never part of Soul. If a copy is on this PC (the
# owner's own, or taken out of AULA's public updater with
# `tools/sonix_overlay.py extract`), point SONIX_STOCK_MAX152 at it and these
# checks run on the real bytes.
MAX152 = os.environ.get("SONIX_STOCK_MAX152", "")


@unittest.skipUnless(MAX152 and Path(MAX152).is_file(), "set SONIX_STOCK_MAX152 to a MINI 60 HE MAX V1.52 stock .bin")
class RealMax152(unittest.TestCase):
    RID = "aula-mini60hemax-v1.52"

    @classmethod
    def setUpClass(cls):
        cls.R = RECIPES[cls.RID]
        cls.stock = Path(MAX152).read_bytes()
        cls.ov = so.load_overlay()

    def test_recipe_matches_the_file(self):
        self.assertEqual(hashlib.sha256(self.stock).hexdigest(), self.R["sha256"])
        so.check_image(self.stock)

    def test_evidence_in_the_code(self):
        """The literal pools and instructions the recipe was read from."""
        img = self.stock
        w = lambda a: struct.unpack_from("<I", img, a)[0]  # noqa: E731
        self.assertEqual(so.decode_bl(0x153FC, img[0x153FC:0x15400]), 0x6BCC)
        self.assertEqual(so.decode_bl(0x15400, img[0x15400:0x15404]), 0x192C)
        self.assertEqual(img[0x15404:0x15406], b"\xfa\xe7")                 # b 0x153FC
        self.assertEqual(w(0x3C), 0x10BA9)                                     # SysTick vector
        self.assertEqual(so.decode_bl(0x10BAA, img[0x10BAA:0x10BAE]), 0x3FE8)
        self.assertEqual(w(0x3FF4), 0x200004A4)                                # tick base; +4 = ms
        self.assertEqual(img[0x3FEA:0x3FF2], bytes.fromhex("4168027811444160"))  # ldr r1,[r0,#4]; ldrb r2,[r0]; add; str [r0,#4]
        self.assertEqual(w(0x6138), 0x16B3E)                                   # default map in the key route
        self.assertEqual(w(0x6140), 0x16A96)                                   # idx2slot
        self.assertEqual(w(0x615C), 0x2000360E)                                # held bitmap (type-0 path)
        self.assertEqual(w(0x613C), 0x2000008C)                                # event keycode
        self.assertEqual(w(0x6160), 0x20000090)                                # event down
        self.assertEqual(w(0x1296C), 0x20000088)                               # event builder base
        self.assertEqual(img[0x127EA:0x127EE], bytes.fromhex("3879127a"))      # ldrb r0,[r7,#4]; ldrb r2,[r2,#8]
        self.assertEqual(struct.unpack_from("<4I", img, 0x17FA4), (0x185E8, 0x20001330, 0x63C8, 0x12B28))
        self.assertEqual(0x20001330 + 0x63C8, self.R["sp"])                    # zero-init ends at the stack top
        self.assertFalse(any(img[0x18600:0x7DF00]))                            # nothing after the image

    def test_patch_on_the_real_file(self):
        img, rep = so.patch(self.stock, self.ov, {"qstop": [("a", "d"), ("w", "s")], "multi": [("f", 3, 20)], "bypass": "esc"})
        self.assertEqual(rep["recipe"], self.RID)
        self.assertLessEqual(rep["changedBytes"], self.R["overlay"]["size"] + 4)

    def test_stock_event_builder_takes_the_overlay_keys(self):
        """The overlay drives the REAL stock event builder of V1.52: a Quick
        Stop tap of D lands in the stock 6-key report list and leaves it."""
        img, _ = so.patch(self.stock, self.ov, {"qstop": [("a", "d")], "multi": [], "bypass": None})
        b = Board(img, self.R, real=True)
        b.idx = {"a": 11, "d": 27}
        base = 0x20000088
        rep = lambda: bytes(b.uc.mem_read(base + 0x56, 8))  # noqa: E731
        b.run(0, 50)
        b.held = {"a"}
        b.run(50, 200)
        b.held = set()
        b.tick(200)
        self.assertEqual(b.events, [(200, 0x07, 1)])
        self.assertEqual(b.uc.mem_read(base + 5, 1)[0], 1, "one key in the stock key list")
        self.assertIn(0x07, rep()[2:], "D is in the stock report")
        self.assertEqual(b.uc.mem_read(base + 0x19, 1)[0], 1, "stock report marked to send")
        b.run(201, 260)
        self.assertEqual(b.events[-1], (240, 0x07, 0))
        self.assertEqual(b.uc.mem_read(base + 5, 1)[0], 0, "the key list is empty again")
        self.assertNotIn(0x07, rep()[2:])
        self.assertEqual(b.bad, [])

    def test_stock_event_builder_modifier(self):
        img, _ = so.patch(self.stock, self.ov, {"qstop": [], "multi": [("lshift", 2, 10)], "bypass": None})
        b = Board(img, self.R, real=True)
        b.idx = {"lshift": 4}
        b.run(0, 10)
        b.held = {"lshift"}
        b.tick(10)
        b.tick(20)                       # Multi-tap: up at +10
        self.assertEqual(b.events[0], (20, 0xE1, 0))
        self.assertEqual(b.uc.mem_read(0x20000088 + 0x56, 1)[0] & 0x02, 0, "LShift bit cleared in the stock modifier byte")
        b.tick(30)
        self.assertEqual(b.events[1], (30, 0xE1, 1))
        self.assertEqual(b.uc.mem_read(0x20000088 + 0x56, 1)[0] & 0x02, 0x02, "LShift bit set in the stock modifier byte")
        self.assertEqual(b.bad, [])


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
            o, again = so.build(Path(td) / "o.json"), so.build(Path(td) / "o2.json")
        self.assertEqual(o, again, "two builds differ")
        stale = "app/firmware/sonix/soul-sonix-overlay.json is stale: run build"
        self.assertEqual(o["source"], self.ov["source"], stale)
        # Another compiler makes other bytes from the same source
        ver = subprocess.run([so.tool("arm-none-eabi-gcc"), "-dumpfullversion"], capture_output=True, text=True).stdout.strip()
        if ver == "14.2.1":
            self.assertEqual(o["sha256"], self.ov["sha256"], stale)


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

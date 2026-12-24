"""The two keyboard lanes on the real soul-at32-ml2 image (Unicorn), through
TinyUSB's own code and the USB core's registers.

    python lanes_emu.py build/soul-at32-ml2/firmware.elf [--old OLD.elf]

check_vendor_emu.py's chip, started up to the main loop, then tud_init and a
pretend PC: it reads the descriptors, sends SET_CONFIGURATION (TinyUSB opens
the endpoints: the FIFO space is read from the registers it wrote), and takes
reports by raising the core's interrupts (FIFO empty, transfer complete, start
of microframe) and running the real OTGHS_IRQHandler. A report is the bytes
the firmware wrote into that endpoint's FIFO.

--old: an image built before the lanes (or with SOUL_TWO_LANES 0): with the
setting off, the descriptors must be the same bytes.
"""
import struct
import sys
from pathlib import Path

_dir = Path(__file__).resolve().parent
_src = (_dir / "check_vendor_emu.py").read_text()
_head = _src[: _src.index('name = "RongYuan" if RY')]
_start = _src[_src.index("def start(pins"): _src.index("def poke_usb(")]
exec(compile(_head + '\nRUNNING = "analog_init"\n' + _start, "check_vendor_emu.py", "exec"))

B = 0x40040000                      # OTGHS
GINTSTS, GINTMSK, GRXFSIZ, DIEPTXF0, DIEPTXF = B + 0x14, B + 0x18, B + 0x24, B + 0x28, B + 0x104
DAINT, DIEPEMPMSK, DCTL = B + 0x818, B + 0x834, B + 0x804
LANE1, HIDEP, RAWEP, XIN, LANE2 = 1, 2, 3, 4, 5
FIFO_WORDS = 4096 // 4              # the AT32F405's high-speed core: 4 KB
SOF, USBRST, ENUMDNE, IEPINT = 1 << 3, 1 << 12, 1 << 13, 1 << 18
XFRC, TXFE = 1, 1 << 7


def epin(ep, reg):
    return B + 0x900 + 0x20 * ep + reg


class Board(Chip):
    """The chip with the USB core's registers a transfer needs"""
    def __init__(self, *a, **kw):
        self.intr = {}              # endpoint -> DIEPINT
        self.sof = False
        self.bus = 0                # USBRST, ENUMDNE pending
        self.fifo = {}              # endpoint -> bytes written since armed
        self.got = []               # (endpoint, report) taken by the PC
        super().__init__(*a, **kw)

    def _rd(self, off, sz, base):
        a = base + off & ~3
        v = None
        if a == GINTSTS:
            v = self.bus | (SOF if self.sof else 0) | (IEPINT if any(self.intr.values()) else 0)
        elif a == DAINT:
            v = sum(1 << e for e, x in self.intr.items() if x)
        elif B + 0x900 <= a < B + 0xA00 and a & 0x1F == 8:
            v = self.intr.get((a - B - 0x900) >> 5, 0)
        elif B + 0x900 <= a < B + 0xA00 and a & 0x1F == 0x18:
            v = 256                 # DTXFSTS: room for everything
        elif a == B + 0x40:
            v = 0x4F542000          # the core's ID, as check_dwc2 wants it
        elif a == B + 0x48:
            v = 1 << 6 | 7 << 10    # GHWCFG2: a UTMI+ high-speed PHY, 7 endpoints and EP0
        if v is None:
            return super()._rd(off, sz, base)
        return (v >> (8 * (off & 3))) & ((1 << (8 * sz)) - 1)

    def _wr(self, off, sz, v, base):
        a = base + off & ~3
        if a == GINTSTS:
            self.bus &= ~v
            if v & SOF:
                self.sof = False
        elif B + 0x900 <= a < B + 0xA00 and a & 0x1F == 8:
            e = (a - B - 0x900) >> 5
            self.intr[e] = self.intr.get(e, 0) & ~v
        elif B + 0x1000 <= a < B + 0x1000 * 9:
            e = (a - B >> 12) - 1
            self.fifo[e] = self.fifo.get(e, b"") + v.to_bytes(sz, "little")
        else:
            super()._wr(off, sz, v, base)

    # The PC ----------------------------------------------------------------
    def irq(self):
        self.call("OTGHS_IRQHandler")

    def armed(self, ep):
        return bool(self.shadow.get(epin(ep, 0), 0) >> 31 & 1)

    def load(self):
        """The core asks for the armed endpoints' bytes (FIFO empty)"""
        for ep in range(8):
            if self.armed(ep) and self.shadow.get(DIEPEMPMSK, 0) >> ep & 1:
                self.intr[ep] = TXFE
                self.irq()
                self.intr[ep] = 0

    def take(self, *eps, sof=False):
        """The PC's polls of these endpoints, one interrupt for all of them;
        those with nothing in them answer NAK. The callbacks run in the next
        tud_task."""
        self.load()
        self.sof = sof
        n = 0
        for ep in eps:
            if self.armed(ep):
                size = self.shadow.get(epin(ep, 0x10), 0)
                self.shadow[epin(ep, 0)] &= ~(1 << 31)
                self.got.append((ep, self.fifo.pop(ep, b"")[: self.length.get(ep, 64)], size))
                self.intr[ep] = XFRC
                n += 1
        if n or sof:
            self.irq()
        return n

    length = {}

    def task(self):
        self.call("tud_task_ext", 0, 0)

    def loop(self, ms=None):
        if ms is not None:
            self.ms = ms
        self.uc.mem_write(SYMS["counter"], struct.pack("<I", self.ms))
        self.task()
        self.call("hid_task")

    def setup(self, *b):
        self.uc.mem_write(SCRATCH, bytes([1, 6]) + bytes(2) + bytes(b))
        self.call("dcd_event_handler", SCRATCH, 0)
        self.task()

    def status(self):
        self.take(0)
        self.task()


def Chip(**kw):                     # what start() makes
    return Board(image=IMAGE, **kw)


def board(two=0, xinput=0, rate=0, speed=2):
    n = start({})
    assert n.stopped_at == RUNNING
    ee = n.r32(SYMS["eeconfig"])
    opt = ee + 4 + 2 + 4 + 2 * 110
    n.uc.mem_write(opt, struct.pack("<H", 4 | rate << 12 | xinput))
    n.opt = opt
    n.two = n.r32(SYMS["soul_settings"]) + SETTINGS_SIZE - 1
    n.uc.mem_write(n.two, bytes([two]))
    n.uc.mem_write(SYMS["_usbd_dev"] + 2, bytes([speed]))
    n.ms = 5000
    return n


def config(n, cb="tud_descriptor_configuration_cb"):
    a = n.call(cb, 0)
    d = n.rd(a, 9)
    return n.rd(a, d[2] | d[3] << 8)


def parse(d):
    """-> [(interface, class, subclass, protocol, [(endpoint, size, interval)], report length)]"""
    out, i = [], 9
    while i < len(d):
        assert d[i] and i + d[i] <= len(d), "a descriptor runs past the end"
        if d[i + 1] == 4:
            out.append([d[i + 2], *d[i + 5:i + 8], [], 0])
            assert d[i + 4] in (1, 2)
            left = d[i + 4]
        elif d[i + 1] == 0x21 and out[-1][1] == 3:
            out[-1][5] = d[i + 7] | d[i + 8] << 8
        elif d[i + 1] == 5:
            out[-1][4].append((d[i + 2], d[i + 4] | d[i + 5] << 8, d[i + 6]))
            left -= 1
            assert left >= 0 and d[i + 3] == 3
        i += d[i]
    assert i == len(d)
    return out


# The setting is soul_settings_t's last byte; its size is in its own header
n0 = start({})
SETTINGS_SIZE = struct.unpack("<H", n0.rd(n0.r32(SYMS["soul_settings"]) + 6, 2))[0]
SCRATCH = SYMS["staged_buffer"]
ok(n0.rd(n0.r32(SYMS["soul_settings"]) + SETTINGS_SIZE - 1, 1) == b"\0", "the setting is off by default")

# 1. Descriptors ------------------------------------------------------------
for xinput in (0, 1):
    off = config(board(0, xinput))
    on = config(board(1, xinput))
    p = parse(on)
    ok(on[:2] == off[:2] and on[5:9] == off[5:9] and on[9:len(off)] == off[9:] and len(on) == len(off) + 25,
       f"xinput={xinput}: the second keyboard comes after the unchanged rest")
    ok(on[4] == off[4] + 1 == len(p), f"xinput={xinput}: {on[4]} interfaces")
    ok(on[2] | on[3] << 8 == len(on), f"xinput={xinput}: total length {len(on)}")
    ok([x[0] for x in p] == ([0, 1, 2, 3, 4] if xinput else [0, 1, 2, 4]), f"interface numbers {[x[0] for x in p]}")
    eps = [e[0] for x in p for e in x[4]]
    ok(len(eps) == len(set(eps)), f"every endpoint once {[hex(e) for e in eps]}")
    ok(p[-1][1:5] == [3, 0, 0, [(0x80 | LANE2, 64, 1)]] and p[-1][5] == p[0][5],
       f"the second keyboard: HID, no boot protocol, endpoint 5 every 125 us, the first's report ({p[-1]})")
    ok(p[0][1:4] == [3, 1, 1], "the first is still the boot keyboard")
    for what, d in (("full speed", config(board(1, xinput, speed=0))),
                    ("full-speed twin", config(board(1, xinput), "tud_descriptor_other_speed_configuration_cb")),
                    ("4000 Hz", config(board(1, xinput, rate=1))),
                    ("refused before", config(board(2, xinput))), ("erased", config(board(255, xinput)))):
        ok(d[4] == off[4] and len(d) == len(off), f"xinput={xinput}, {what}: one keyboard")
    if "--old" in sys.argv:
        old = Path(sys.argv[sys.argv.index("--old") + 1]).resolve()
        keep = SYMS, IMAGE, APP, ORIGIN
        SYMS, IMAGE = symbols(old), old.with_name(old.stem + ".bin").read_bytes()
        try:
            APP = SYMS["g_pfnVectors"]
            m = start({})
            m.uc.mem_write(m.r32(SYMS["eeconfig"]) + 230, struct.pack("<H", 4 | xinput))
            m.uc.mem_write(SYMS["_usbd_dev"] + 2, b"\2")
            ok(config(m) == off, f"xinput={xinput}: off = the old firmware's {len(off)} bytes")
        finally:
            SYMS, IMAGE, APP, ORIGIN = keep


# 2. TinyUSB sets it up: endpoints and FIFO space ---------------------------
def plugged(**kw):
    n = board(**kw)
    n.uc.mem_write(SCRATCH, bytes([1, 2, 0, 0]))              # tusb_rhport_init_t: device, high speed
    n.call("tud_rhport_init", 1, SCRATCH)
    n.bus = USBRST | ENUMDNE                                  # bus reset, high speed (DSTS 0)
    n.irq()
    n.task()
    n.length = {LANE1: 28, LANE2: 28}
    n.setup(0, 9, 1, 0, 0, 0, 0, 0)                           # SET_CONFIGURATION 1
    n.status()
    return n


for xinput in (0, 1):
    n = plugged(two=1, xinput=xinput)
    ok(n.call("tud_mounted") & 1, f"xinput={xinput}: TinyUSB takes the configuration")
    rx = n.shadow[GRXFSIZ]
    room = [(0, rx, "RX")]
    for ep in range(6):
        r = n.shadow.get(DIEPTXF0 if ep == 0 else DIEPTXF + 4 * (ep - 1), 0)
        if ep == XIN and not xinput:
            ok(r == 0, "no gamepad: no FIFO for it")
            continue
        room.append((r & 0xFFFF, r >> 16, f"IN {ep}"))
        ctl = n.shadow.get(epin(ep, 0), 0)
        if ep:
            ok(ctl & 0x7FF == (32 if ep == XIN else 64) and ctl >> 15 & 1 and ctl >> 18 & 3 == 3 and ctl >> 22 & 15 == ep,
               f"endpoint {ep}: active, interrupt, own FIFO ({ctl:#x})")
    room.sort()
    ok(all(a[0] + a[1] <= b[0] for a, b in zip(room, room[1:])), f"no FIFO overlaps: {room}")
    ok(room[-1][0] + room[-1][1] <= FIFO_WORDS, "all of it inside the core's 4 KB")
    used = sum(x[1] for x in room)
    print(f"  gamepad {'on' if xinput else 'off'}: FIFO words " + ", ".join(f"{x[2]} {x[1]}" for x in room)
          + f": {used} of {FIFO_WORDS}")
    a = n.call("tud_hid_descriptor_report_cb", 3)
    ok(a == n.call("tud_hid_descriptor_report_cb", 0) != 0, "its report descriptor is the first keyboard's")

# 3. Reports ----------------------------------------------------------------
HID = struct.unpack("<256H", IMAGE[SYMS["keycode_to_hid"] - ORIGIN:][:512])
KC = {}
for i, h in enumerate(HID):
    KC.setdefault(h, i)             # the first is the key itself
A, D, S_, W = (KC[h] for h in (4, 7, 22, 26))


def key(n, kc, down):
    n.call("hid_keycode_add" if down else "hid_keycode_remove", kc)
    n.call("hid_send_reports")


def keys(r):
    return {i for i in range(8 * (len(r) - 8)) if r[8 + i // 8] >> (i % 8) & 1}


def taken(n, *eps, **kw):
    n.got.clear()
    n.take(*eps, **kw)
    n.loop()
    return {ep: keys(r) for ep, r, _s in n.got}


STATE, DROPS = SYMS["hid_lane2_state"], SYMS["hid_lane2_drops"]
n = plugged(two=1)
n.loop()
ok(n.rd(STATE, 1) == b"\1", "set up: lane 2 is there, not in use yet")
key(n, D, True)
got = taken(n, LANE1)
ok(got == {LANE1: {7}}, f"before the PC took lane 2, D goes out on lane 1 ({got})")
key(n, D, False)
got = taken(n, LANE1, LANE2)
ok(got == {LANE1: set(), LANE2: set()} and n.rd(STATE, 1) == b"\2", f"the PC took lane 2's empty report: in use ({got})")
key(n, A, True)
key(n, D, True)
got = taken(n, LANE1, LANE2)
ok(got == {LANE1: {4}, LANE2: {7}}, f"A and D changed together: one each, in the same microframe ({got})")
key(n, A, False)
key(n, W, True)
key(n, S_, True)
got = taken(n, LANE1, LANE2)
got2 = taken(n, LANE1, LANE2)
ok(got == {LANE1: set(), LANE2: {7, 22}} and got2 == {LANE1: {26}}, f"A up, W and S down ({got}, {got2})")
for k in (D, W, S_):
    key(n, k, False)
taken(n, LANE1, LANE2)
taken(n, LANE1, LANE2)
ok(n.got == [] or n.got[-1][1][8:] == bytes(20), "all up")

# The PC stops taking lane 2: over to lane 1 after 5 ms, nothing stays down
key(n, D, True)
ok(taken(n, LANE1) == {}, "D waits on lane 2")
n.loop(n.ms + 5)
ok(taken(n, LANE1) == {}, "... 5 ms")
n.loop(n.ms + 1)
got = taken(n, LANE1)
ok(got == {LANE1: {7}} and n.rd(DROPS, 1) == b"\1", f"... then goes out on lane 1 ({got})")
key(n, S_, True)
ok(taken(n, LANE1) == {LANE1: {7, 22}}, "S too")
key(n, D, False)
key(n, S_, False)
n.take(LANE1), n.loop(), n.take(LANE1), n.loop()
ok(keys(n.got[-1][1]) == set(), "and both up")
got = [taken(n, LANE1, LANE2), taken(n, LANE1, LANE2)]
ok(got[0] == {LANE2: {7}} and got[1] == {LANE2: set()} and n.rd(STATE, 1) == b"\2",
   f"it takes lane 2 again: the old report, then all up, in use again ({got})")

# Boot protocol, asked for by the PC
n.length = {LANE1: 8, LANE2: 28}
n.setup(0x21, 0x0B, 0, 0, 0, 0, 0, 0)                         # SET_PROTOCOL boot, interface 0
n.status()
n.loop()
key(n, D, True)
n.got.clear()
n.take(LANE1, LANE2)
n.loop()
ok([(e, r) for e, r, _s in n.got] == [(LANE1, bytes([0, 0, 7, 0, 0, 0, 0, 0]))] and n.got[0][2] & 0x7FFFF == 8,
   f"boot protocol: D in the 8-byte report on lane 1 ({n.got})")

# 4. The try-out and the command ---------------------------------------------
n = plugged(two=1)
n.loop()
taken(n, LANE1, LANE2)


def command(n, *b):
    n.uc.mem_write(SYMS["in_buf"], bytes([0xBC, *b]).ljust(64, b"\0"))
    n.call("command_process")
    return n.rd(SYMS["out_buf"], 64)


r = command(n)
ok(r[0] == 0xBC and r[1:5] == bytes([1, 2, 0, 0]) and r[5] == 216, f"0xBC: on, in use, never dropped, no try-out ({r[:6].hex()})")
r = command(n, 2)
ok(r[4] == 1, "the try-out runs")
n.loop()
n.cyc_step = 0
CYC, frames, both = 0xE0001004, 200, 0
n.shadow[GINTMSK] = n.shadow.get(GINTMSK, 0) & ~SOF
for f in range(frames):
    n.got.clear()
    n.shadow[CYC] = f * 27000 + 1000
    if n.shadow[GINTMSK] & SOF:
        n.take(sof=True)
    n.shadow[CYC] += 216 * 4                                  # lane 1 4 us into the microframe
    n.take(LANE1)
    n.shadow[CYC] += 216 * 3 // 2                             # lane 2 1.5 us later
    n.take(LANE2)
    n.loop(5000 + f // 8)
    both += [e for e, _r, _s in n.got] == [LANE1, LANE2]
ok(both == frames, f"both lanes taken in every microframe ({both} of {frames}), nothing pressed")
ok(n.shadow[GINTMSK] & SOF, "the start-of-microframe interrupt is on")
n.loop(n.ms + 3000)
n.take(LANE1, LANE2)
n.loop()
ok(not n.armed(LANE1) and not n.armed(LANE2), "the try-out ends by itself")
n.take(sof=True)
ok(not n.shadow[GINTMSK] & SOF, "and TinyUSB switches that interrupt off again")
r = command(n)
ms, t1, t2, first2, gmin, gmax, gsum, gn, amin, amax, asum, an = struct.unpack("<12I", r[8:56])
ok(r[4] == 2 and t1 >= frames and t2 >= frames and first2 == 0, f"counted {t1} and {t2} in {ms} ms")
ok(gmin == gmax == 324 and gsum == gn * 324 and gn >= frames - 1, f"between the lanes: {gmin / 216} us ({gn} times)")
ok(amin == amax == 864, f"lane 1 {amin / 216} us after the start of the microframe")
r = command(n, 1, 0, 2)
ok(r[0] == 0xBC and r[1] == 0 and struct.unpack("<H", n.rd(n.opt, 2))[0] & 0x3004 == 0x2004
   and n.rd(SYMS["command_reconnect"], 1) == b"\1", "set: one lane at 2000 Hz, one reconnect due")
ok(command(n, 1, 1, 0)[1] == 1, "set: two lanes")
ok(all(command(n, *b)[0] == 0xFF for b in ((1, 1, 1), (1, 2, 0), (1, 0, 4), (3,))), "anything else is refused")

print(f"lanes: {checks} checks, {fails} failed")
sys.exit(1 if fails else 0)

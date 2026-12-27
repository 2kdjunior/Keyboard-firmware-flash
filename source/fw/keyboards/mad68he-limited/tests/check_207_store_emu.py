"""Settings store and command checks (Soul HE 2.07) in Unicorn, on the real
Soul 68 HE build.

usage: python check_207_store_emu.py firmware.elf   (raw.bin next to it)

The flash model here erases: a sector erase (FLASH_CR SER + STRT) fills the
sector with 0xFF, so a consolidation really clears the write log, and the
sector image can be cut (a power loss) and booted again.

1. watchdog: every settings erase runs with the IWDG stretched to its longest
   (prescaler /256, reload 4095), and the rescue timeout (/32, 2000) is back
   afterwards
2. torn write, new order (payload word in, header word not): the next start
   sees it, consolidates and every setting is as before
3. torn write, old order (header in, payload 0xFF, from an older build):
   the Soul key and the actuation it hit are put back to defaults instead of
   a dead key (top dead zone 255); the rest untouched
4. interrupted migration (v1.12 settings, power cut half way through the
   migration's writes): the next start finds the old settings and migrates
   again; the result is the same as an uninterrupted migration
5. clean-up timing: with the write log half full (2.10, was 4 KB left),
   writes still go in the log; no consolidation while a key is held, nor in
   the first 30 s after; one once idle (or USB suspended); the settings
   booted from the consolidated sector match. 2.10: a full log with a key
   down (or one let go under 30 s ago; 3 s before round 3) does not
   consolidate: the writes wait
   in the cache, a transaction too, and a power cut loses them all together;
   the idle clean-up writes them; a full log on an idle keyboard
   consolidates at once; a clean-up still waiting at power-off runs at the
   next start
6. commands: Intent speed 1 -> 3, intent point 1 -> 4 (2 past the top dead
   zone), actuation 0 -> 4 and 255 -> 250, Continuous 5 -> 1, absurd
   calibration, a backwards analog curve and an advanced key of unknown type
   refused
"""
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "mad60he" / "tests"))
from hmk_emu import Board  # noqa: E402
from unicorn import UC_HOOK_MEM_WRITE  # noqa: E402
from unicorn.arm_const import UC_ARM_REG_PC, UC_ARM_REG_R0  # noqa: E402

ELF = Path(sys.argv[1])
N_KEYS, N_PROFILES = 68, 4
SECTOR11, SECTOR_SIZE = 0x080E0000, 0x20000
FLASH_CR, IWDG_PR, IWDG_RLR = 0x40023C10, 0x40003004, 0x40003008
VIRTUAL, LOG = 16384, 65536
LOG_START, END = VIRTUAL + 4, VIRTUAL + LOG
SOUL_OFFSET = 12288
SOUL_KEYS = SOUL_OFFSET + 8
GLOBAL = 378                       # eeconfig global part (68 keys, 4 layers, RGB)
ACT0 = GLOBAL + 4 * N_KEYS         # profile 0 actuation map
CMD_BUF, DATA_BUF = 0x20018000, 0x20010000
SET_CAL, SET_ACT, GET_ACT, SET_AK, SET_GP_OPT = 7, 131, 130, 133, 139
GET_KEYS, SET_KEYS = 0xC1, 0xC2
DEFAULT_SOUL = [3, 0, 0, 6, 8, 8]
DEFAULT_ACT = [116, 11, 11, 0]


CRC_DR, CRC_CR = 0x40023000, 0x40023008
CRC_TABLE = []
for _i in range(256):
    _c = _i << 24
    for _ in range(8):
        _c = ((_c << 1) ^ 0x04C11DB7) if _c & 0x80000000 else _c << 1
    CRC_TABLE.append(_c & 0xFFFFFFFF)


def crc_word(crc, w):
    """STM32 CRC unit: CRC-32/MPEG-2 over one 32-bit word, most significant byte first."""
    for sh in (24, 16, 8, 0):
        crc = ((crc << 8) & 0xFFFFFFFF) ^ CRC_TABLE[((crc >> 24) ^ (w >> sh)) & 0xFF]
    return crc


class Store(Board):
    """Board whose flash erases and whose CRC unit computes (the shared model
    passes any blank sector as good), with a record of the watchdog at each
    erase."""

    def __init__(self, elf, sector=None, cut_after=None):
        self.crc = 0xFFFFFFFF
        super().__init__(elf)
        self.erases = []                     # (sector, IWDG PR, IWDG RLR)
        self.armed = False
        self.cut_after = cut_after
        self.writes_armed = 0
        if sector is not None:
            self.uc.mem_write(SECTOR11, sector)
        self.uc.hook_add(UC_HOOK_MEM_WRITE, self._cut, begin=SECTOR11, end=SECTOR11 + SECTOR_SIZE - 1)
        S = self.syms
        self.skip |= {S["analog_init"], S["matrix_init"], S["hid_send_reports"]}
        self.mounted = self.suspended = 0
        for name, attr in (("tud_mounted", "mounted"), ("tud_suspended", "suspended")):
            self.skip.add(S[name])
            self.calls[S[name]] = lambda bd, attr=attr: bd.uc.reg_write(UC_ARM_REG_R0, getattr(bd, attr))
        self.calls[S["migration_try_migrate"]] = lambda bd: setattr(bd, "armed", True)

    def _rd(self, off, sz, base):
        if base + off == CRC_DR:
            return self.crc
        return super()._rd(off, sz, base)

    def _wr(self, off, sz, v, base):
        super()._wr(off, sz, v, base)
        a = base + off
        if a == CRC_DR:
            self.crc = crc_word(self.crc, v)
        elif a == CRC_CR and v & 1:
            self.crc = 0xFFFFFFFF
        if a == FLASH_CR and v & 0x10002 == 0x10002:        # SER + STRT
            n = (v >> 3) & 0xF
            self.erases.append((n, self.shadow.get(IWDG_PR), self.shadow.get(IWDG_RLR)))
            if n == 11:
                self.uc.mem_write(SECTOR11, b"\xff" * SECTOR_SIZE)
            self.shadow[FLASH_CR] &= ~0x10000                  # STRT clears when done

    def _cut(self, uc, acc, addr, size, value, data):
        if self.armed and self.cut_after is not None:
            self.writes_armed += 1
            if self.writes_armed >= self.cut_after:
                uc.emu_stop()                                  # the power goes

    def boot(self):
        self.stop.add(self.syms["tud_rhport_init"])
        self.run(count=60_000_000)
        self.stop.discard(self.syms["tud_rhport_init"])
        return self.reg(UC_ARM_REG_PC) == self.syms["tud_rhport_init"]

    def sector(self):
        return bytes(self.uc.mem_read(SECTOR11, SECTOR_SIZE))

    def cache(self, n=VIRTUAL):
        return bytes(self.uc.mem_read(self.syms["wl_cache"], n))

    def var(self, name, size=4):
        return int.from_bytes(bytes(self.uc.mem_read(self.syms[name], size)), "little")

    def command(self, *payload, expect=True):
        self.uc.mem_write(CMD_BUF, bytes(payload).ljust(64, b"\0"))
        self.run(self.syms["command_enqueue"], count=100_000, args=(CMD_BUF, 64))
        self.run(self.syms["command_task"], count=5_000_000)
        out = bytes(self.uc.mem_read(self.syms["out_buf"], 64))
        self.uc.mem_write(self.syms["command_response_pending"], b"\0")
        ok = out[0] == payload[0]
        assert ok == expect, f"command {payload[0]:#x} {'refused' if expect else 'accepted'}"
        return out

    def wl_write(self, addr, data):
        self.uc.mem_write(DATA_BUF, bytes(data))
        self.run(self.syms["wear_leveling_write"], count=20_000_000, args=(addr, DATA_BUF, len(data)))
        assert self.reg(UC_ARM_REG_R0) & 0xFF == 1, "wear_leveling_write failed"

    def soul_key(self, profile, key):
        return list(self.cache()[SOUL_KEYS + (profile * N_KEYS + key) * 6:][:6])

    def act(self, profile, key):
        out = self.command(GET_ACT, profile, key)
        return list(out[1:5])


def boot(sector=None, **kw):
    b = Store(ELF, sector, **kw)
    assert b.boot(), f"did not reach USB start: {b.reg(UC_ARM_REG_PC):#x}"
    return b


def word(v):
    return struct.pack("<I", v)


def entry(addr, data):
    """A write-log entry (layout above 8 KB: 14-bit address, 10-bit length)."""
    raw = bytes(data).ljust(5, b"\0")
    head = addr | len(data) << 14 | raw[0] << 24
    return word(head), raw[1:5]


def at(sector, off, data):
    s = bytearray(sector)
    s[off:off + len(data)] = data
    return bytes(s)


# 1. first start on blank flash: defaults written, watchdog stretched for the erase
b0 = boot()
assert b0.erases and all(e == (11, 6, 0xFFF) for e in b0.erases), f"erase with watchdog {b0.erases}"
assert b0.shadow[IWDG_PR] == 3 and b0.shadow[IWDG_RLR] == 2000, "watchdog not back to the rescue timeout"
assert b0.soul_key(0, 5) == DEFAULT_SOUL and list(b0.cache()[ACT0:ACT0 + 4]) == DEFAULT_ACT
assert b0.act(0, 0) == DEFAULT_ACT, "actuation map offset"
print(f"1 watchdog: {len(b0.erases)} settings erase(s), each with the IWDG at /256 x 4095 "
      "(about 32 s), back to /32 x 2000 after")

# a few settings away from the defaults, then the image the torn writes start from
b0.command(SET_KEYS, 0, 5, 1, 2, 10, 0, 6, 12, 8)
b0.command(SET_ACT, 0, 7, 1, 60, 5, 5, 0)
assert b0.soul_key(0, 5) == [2, 10, 0, 6, 12, 8] and b0.act(0, 7) == [60, 5, 5, 0]
assert list(b0.cache()[ACT0 + 28:ACT0 + 32]) == [60, 5, 5, 0], "actuation map offset"
base, base_cache = b0.sector(), b0.cache()
W = b0.var("write_address")
assert LOG_START < W < END and base[W:W + 8] == b"\xff" * 8, W

# 2. power lost between the payload word and the header word (new order)
head, payload = entry(SOUL_KEYS + 5 * 6, [1, 0, 0, 9, 9])
b2 = boot(at(base, W + 4, payload))
assert b2.erases, "torn entry not cleaned up (no consolidation)"
assert b2.cache() == base_cache, "settings changed by a torn entry"
assert b2.var("write_address") == LOG_START and b2.sector()[W:W + 8] == b"\xff" * 8
print("2 torn write (payload in, header not): seen at start, consolidated, every setting as before")

# 3. old order: header in, payload never written (0xFF)
b3 = boot(at(base, W, head))
assert b3.soul_key(0, 5) == DEFAULT_SOUL, f"Soul key after a torn entry {b3.soul_key(0, 5)}"
head_a, _ = entry(ACT0 + 7 * 4, [60, 5, 5, 0])
b3a = boot(at(base, W, head_a))
assert b3a.act(0, 7) == DEFAULT_ACT, f"actuation after a torn entry {b3a.act(0, 7)}"
others = [i for i in range(VIRTUAL) if not (SOUL_KEYS + 30 <= i < SOUL_KEYS + 36)]
assert all(b3.cache()[i] == base_cache[i] for i in others), "a torn Soul entry changed other settings"
print(f"3 torn write from an older build (header, payload 0xFF): Soul key 5 back to the defaults "
      f"{DEFAULT_SOUL} (not top dead zone 255), actuation 7 back to {DEFAULT_ACT}; nothing else touched")

# 4. migration cut short. v1.12 settings: v1.13 without the lighting idle byte
assert b0.r32(b0.syms["eeconfig"]) == b0.syms["wl_cache"]
end_off = base_cache.index(word(0x0A4B4D48), GLOBAL)          # magic end
total = end_off + 4
b0.command(129, 2, 1, 3, 3, 0x10, 0x11, 0x12)                # profile 2, layer 1: keys 3-5
c13 = b0.cache(total)
v12 = bytearray(c13[:GLOBAL - 1] + c13[GLOBAL:]) + b"\0"
v12[4:6] = struct.pack("<H", 0x010C)
b0.wl_write(0, v12)
old_image = b0.sector()
ref = boot(old_image)
assert ref.cache(total) == c13, "uninterrupted migration differs from the v1.13 settings"
probe = Store(ELF, old_image, cut_after=10 ** 9)
assert probe.boot()
full = probe.writes_armed
boot_cut = Store(ELF, old_image, cut_after=full // 2)
boot_cut.run(count=60_000_000)
assert boot_cut.armed and boot_cut.writes_armed == full // 2, "not cut in the migration"
half = boot_cut.sector()
assert half != old_image
again = boot(half)
assert again.cache(total) == c13, "interrupted migration not redone"
assert struct.unpack_from("<H", again.cache(), 4)[0] == 0x010D
print(f"4 migration v1.12 -> v1.13 cut after {full // 2} of {full} flash words: the next start finds "
      "the old settings (transaction left out) and migrates again, same result as uninterrupted")

# 5. clean-up timing
b5 = boot()
b5.command(SET_KEYS, 1, 9, 1, 2, 4, 0, 7, 9, 8)
S = b5.syms
SOON = LOG // 2                                             # 2.10: half the log (was 4096)
b5.w32(S["write_address"], END - SOON - 100)
n_erase = len(b5.erases)
for i in range(20):                                         # small writes still logged
    b5.wl_write(12000, [i, i + 1, i + 2, i + 3, i + 4])
assert len(b5.erases) == n_erase and b5.var("consolidate_pending", 1) == 1, "not deferred"
assert b5.var("write_address") > END - SOON
b5.mounted = 1
K = 20
kaddr = S["key_matrix"] + K * 10 + 9                         # key_state_t.is_pressed
PRESSED = S.get("matrix_pressed")                            # 3.0: and a bit per pressed key
t = [10_000]


def hold(down):
    b5.uc.mem_write(kaddr, bytes([down]))
    if PRESSED:
        b5.w32(PRESSED + K // 32 * 4, down << K % 32)


def tick(ms):
    t[0] += ms
    b5.w32(S["uwTick"], t[0])
    b5.run(S["main_settings_task"], count=2_000_000)


hold(1)
for _ in range(12):
    tick(500)
assert len(b5.erases) == n_erase, "consolidated while a key was held"
hold(0)
tick(29000)                                                  # 2.08: 30 s, was 2 s
assert len(b5.erases) == n_erase, "consolidated less than 30 s after the last key"
tick(1100)
assert len(b5.erases) == n_erase + 1 and b5.erases[-1] == (11, 6, 0xFFF), b5.erases[n_erase:]
assert b5.shadow[IWDG_PR] == 3 and b5.shadow[IWDG_RLR] == 2000
assert b5.var("consolidate_pending", 1) == 0 and b5.var("write_address") == LOG_START
tick(5000)
assert len(b5.erases) == n_erase + 1, "consolidated again with nothing to do"
check = boot(b5.sector())
assert check.cache() == b5.cache(), "settings lost by the clean-up"
assert check.soul_key(1, 9) == [2, 4, 0, 7, 9, 8]
# USB suspended: clean-up even with a key down
b5.w32(S["write_address"], END - 4000)
b5.wl_write(12000, [9, 9, 9, 9, 9])
hold(1)
tick(100)
assert len(b5.erases) == n_erase + 1
b5.suspended = 1
tick(100)
assert len(b5.erases) == n_erase + 2, "no clean-up while suspended"
b5.suspended = 0
# 2.10: a full log with a key down does not consolidate: the writes wait in
# the cache (a power cut loses them all together), and go in at the idle
# clean-up
assert b5.var("consolidate_pending", 1) == 0 and len(b5.erases) == n_erase + 2
hold(1)
tick(100)
old_cache = b5.cache()
b5.w32(S["write_address"], END - 4)
b5.wl_write(12000, [1, 2, 3, 4, 5])
assert len(b5.erases) == n_erase + 2, "full log consolidated with a key down"
assert b5.var("consolidate_pending", 1) == 1 and b5.var("wl_deferred", 1) == 1
assert b5.var("write_address") == END - 4
held_sector = b5.sector()
b5.wl_write(12010, [6, 7, 8, 9, 10])                        # later writes: cache only
tx_len = 6
b5.run(S["wear_leveling_begin"], count=20_000_000, args=(tx_len,))
assert b5.reg(UC_ARM_REG_R0) & 0xFF == 1, "transaction refused"
b5.wl_write(12020, [1, 1, 1])
b5.wl_write(12024, [2, 2, 2])
b5.run(S["wear_leveling_commit"], count=20_000_000)
assert b5.reg(UC_ARM_REG_R0) & 0xFF == 1, "commit failed"
assert len(b5.erases) == n_erase + 2 and b5.sector() == held_sector, "flash written while deferred"
new_cache = b5.cache()
assert list(new_cache[12000:12005]) == [1, 2, 3, 4, 5] and list(new_cache[12020:12023]) == [1, 1, 1] \
    and list(new_cache[12024:12027]) == [2, 2, 2], list(new_cache[12000:12030])
cut = boot(held_sector)                                     # the power goes now
assert cut.cache() == old_cache, "a power cut kept part of the deferred writes"
hold(0)
tick(2000)
b5.wl_write(12030, [3, 3, 3])                               # 2 s after the key: still busy
assert len(b5.erases) == n_erase + 2, "consolidated within 3 s of the last key"
tick(3000)
b5.wl_write(12033, [4, 4, 4])                               # 5 s after: busy (round 3: was idle)
assert len(b5.erases) == n_erase + 2, "full log consolidated 5 s after the last key"
assert b5.var("wl_deferred", 1) == 1
tick(26000)
assert len(b5.erases) == n_erase + 3, "deferred writes never cleaned up"
assert b5.var("wl_deferred", 1) == 0 and b5.var("write_address") == LOG_START
assert boot(b5.sector()).cache() == b5.cache(), "deferred writes lost by the clean-up"
# an idle keyboard (no key for 30 s): a full log consolidates at once, as before
b5.w32(S["write_address"], END - 4)
b5.wl_write(12000, [5, 4, 3, 2, 1])
assert len(b5.erases) == n_erase + 4 and b5.var("write_address") == LOG_START, "full log not consolidated"
assert boot(b5.sector()).cache() == b5.cache()
# a clean-up still waiting when the keyboard went off: done at the next start
img = bytearray(b5.sector())
wa = b5.var("write_address")
head7, pay7 = entry(12000, [7, 7, 7, 7, 7])
while wa <= END - SOON + 8:
    img[wa:wa + 8] = head7 + pay7
    wa += 8
b7 = boot(bytes(img))
assert b7.erases, "a clean-up waiting at power-off not done at the start"
assert b7.var("write_address") == LOG_START and b7.var("consolidate_pending", 1) == 0
assert list(b7.cache()[12000:12005]) == [7] * 5
print("5 clean-up: from half the log the writes still go in the log; none while a key is held "
      "or within 30 s of it, one once idle (and with USB suspended); a full log with a key down "
      "(or under 30 s after) waits in the cache, a transaction too, a power cut loses them all "
      "together, the idle clean-up keeps them; a full idle log at once; a clean-up waiting at "
      "power-off done at the next start; settings intact after each")

# 6. command checks
b6 = boot()
b6.command(SET_KEYS, 0, 9, 2, 1, 0, 0, 1, 1, 8, 1, 10, 0, 6, 5, 8)
assert b6.soul_key(0, 9) == [1, 0, 0, 3, 4, 8], b6.soul_key(0, 9)
assert b6.soul_key(0, 10) == [1, 10, 0, 6, 12, 8], b6.soul_key(0, 10)
b6.command(SET_KEYS, 0, 0, 1, 0, 120, 90, 6, 8, 8, expect=False)
b6.command(SET_ACT, 0, 3, 3, 0, 5, 0, 7, 255, 0, 0, 0, 1, 4, 4, 0)
assert [b6.act(0, k) for k in (3, 4, 5)] == [[4, 5, 0, 1], [250, 0, 0, 0], [4, 4, 4, 0]]
cal = lambda rest, thr, **kw: b6.command(SET_CAL, *struct.pack("<HH", rest, thr), **kw)
cal(4096, 650, expect=False)
cal(2300, 0, expect=False)
cal(2300, 50, expect=False)
cal(2300, 5000, expect=False)
cal(2300, 650)
cal(4095, 400)                                                # the AT32 boards' default
curve = [4, 20, 85, 95, 165, 170, 255, 255]
b6.command(SET_GP_OPT, 0, *curve, 0x0D)
b6.command(SET_GP_OPT, 0, 4, 20, 165, 95, 85, 170, 255, 255, 0x0D, expect=False)
ak = lambda typ, layer=0, key=5: [layer, key, typ] + [0] * 9
b6.command(SET_AK, 0, 0, 0, 12, *ak(99), expect=False)
b6.command(SET_AK, 0, 0, 0, 12, *ak(3, layer=9), expect=False)
b6.command(SET_AK, 0, 0, 0, 12, *ak(0))
print("6 commands: Intent speed 1 -> 3, intent point 1 -> 4 and 5 -> 12 (top dead zone 10), "
      "actuation 0 -> 4 and 255 -> 250, Continuous 7 -> 1; dead zones over 200, calibration "
      "rest 4096 / threshold 0, 50, 5000, a backwards analog curve and bad advanced keys refused")
print("all ok")

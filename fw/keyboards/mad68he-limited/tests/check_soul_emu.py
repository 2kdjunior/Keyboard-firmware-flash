"""Run the Soul 68 HE build's own features in Unicorn: Intent Trigger, Ultra
Click, the bump guard, dead zones, Key Print and SOCD (Null Bind) together.

usage: python check_soul_emu.py firmware.elf   (raw.bin next to it)

Boots the real firmware up to USB start (ADC and calibration skipped), then
per simulated 250 us step writes the travel of each key into the ADC buffer,
sets the cycle counter, runs matrix_scan() and layout_task(), and records
every key the firmware registers or releases. Settings go in through the
firmware's own raw HID commands (0xC0-0xCA), as the control app sends them.
"""
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "mad60he" / "tests"))
from hmk_emu import Board  # noqa: E402
from unicorn.arm_const import UC_ARM_REG_PC, UC_ARM_REG_R1  # noqa: E402

ELF = Path(sys.argv[1])
N_KEYS, N_PROFILES = 68, 4
A, D, W, S_KEY = 31, 33, 17, 32
BUMP_KEYS = list(range(45, 53))            # Z X C V B N M ,
KC_A, KC_D = 0x02, 0x05
SOUL_OFFSET = 12288
KS = 10                                    # sizeof(key_state_t)
REST, BOTTOM = 2000, 2800                  # inverted ADC levels
F_CPU = 168_000_000
INFO, GET_KEYS, SET_KEYS, KEY_PRINT, KP_STATS, KP_SUGGEST, KP_APPLY, PAIRS, RESET, APPLY_SOCD, LIVE = range(0xC0, 0xCB)
F_INTENT, F_PRINT, F_ULTRA = 1, 2, 4

b = Board(ELF)
S = b.syms
b.skip |= {S["analog_init"], S["matrix_init"], S["hid_send_reports"]}
b.stop |= {S["tud_rhport_init"]}
b.run(count=30_000_000)
assert b.reg(UC_ARM_REG_PC) == S["tud_rhport_init"], hex(b.reg(UC_ARM_REG_PC))
b.stop.discard(S["tud_rhport_init"])
WL = S["wl_cache"]
CMD_BUF = 0x20018000


def command(*payload, expect=True):
    b.uc.mem_write(CMD_BUF, bytes(payload).ljust(64, b"\0"))
    b.run(S["command_enqueue"], count=100_000, args=(CMD_BUF, 64))
    b.run(S["command_task"], count=5_000_000)
    out = bytes(b.uc.mem_read(S["out_buf"], 64))
    b.uc.mem_write(S["command_response_pending"], b"\0")
    ok = out[0] == payload[0]
    assert ok == expect, f"command {payload[0]:#x} {'refused' if expect else 'accepted'}"
    return out


def soul_key(profile, key):
    off = SOUL_OFFSET + 8 + (profile * N_KEYS + key) * 6
    return list(b.uc.mem_read(WL + off, 6))


def set_keys(profile, offset, keys, expect=True):
    body = b"".join(bytes(k) for k in keys)
    return command(SET_KEYS, profile, offset, len(keys), *body, expect=expect)


# 1. first boot: Soul settings written with their defaults, in sector 11 only
magic, version, size = struct.unpack("<IHH", bytes(b.uc.mem_read(WL + SOUL_OFFSET, 8)))
assert magic == 0x4C554F53 and version == 1 and size == 8 + 6 * N_KEYS * N_PROFILES + 8, (hex(magic), version, size)
assert all(soul_key(p, k) == [F_PRINT, 0, 0, 6, 8, 8] for p in range(N_PROFILES) for k in range(N_KEYS))
pairs = list(b.uc.mem_read(WL + SOUL_OFFSET + 8 + 6 * N_KEYS * N_PROFILES, 8))
assert pairs == [A, D, W, S_KEY, 255, 255, 255, 255], pairs
assert all(a >= 0x080E0000 for a in b.flash_writes), "flash write outside sector 11"
out = command(INFO)
assert out[1:5] == b"SOUL" and list(out[5:9]) == [1, N_KEYS, N_PROFILES, 4] and out[17] == 6, list(out[:20])
print("1 first boot: Soul settings at 12 KB with defaults (Key Print on, Intent Trigger off), "
      "pairs A/D and W/S, only sector 11 written; INFO answers (Ultra Click point 6 = 0.10 mm)")

# 2. settings commands: write, read back, refusals
set_keys(0, A, [[F_INTENT | F_PRINT, 0, 0, 6, 8, 8]])
set_keys(0, D, [[F_ULTRA | F_PRINT, 0, 0, 6, 8, 8]])
assert soul_key(0, A)[0] == 3 and soul_key(0, D)[0] == 6
out = command(GET_KEYS, 0, 30)
assert list(out[7:13]) == [3, 0, 0, 6, 8, 8], list(out[1:20])
set_keys(0, 0, [[0, 120, 90, 6, 8, 8]], expect=False)        # dead zones over 200 units
set_keys(4, 0, [[0, 0, 0, 6, 8, 8]], expect=False)           # no profile 4
set_keys(0, 64, [[0] * 6] * 5, expect=False)                 # past the last key
set_keys(0, 0, [[0x80 | F_PRINT, 0, 0, 6, 8, 8]])            # unknown flag bits dropped
assert soul_key(0, 0)[0] == F_PRINT
command(PAIRS, 1, A, A, 255, 255, 255, 255, 255, 255, expect=False)  # a key with itself
command(PAIRS, 1, A, 99, 255, 255, 255, 255, 255, 255, expect=False)  # no key 99
print("2 settings: per-key write / read back; dead zones over 200, profile 4, past the last key "
      "and bad pairs refused; unknown flag bits dropped")

# Key simulation
for k in range(N_KEYS):
    base = S["key_matrix"] + k * KS
    b.uc.mem_write(base, struct.pack("<HHH", REST, REST, BOTTOM))
snap = b.snapshot()
events = []
now = [0]
b.calls[S["layout_register"]] = lambda bd: events.append((now[0], "+", bd.reg(UC_ARM_REG_R1)))
b.calls[S["layout_unregister"]] = lambda bd: events.append((now[0], "-", bd.reg(UC_ARM_REG_R1)))
T_US = [10_000_000]


def step(travel: dict, dt_us=250):
    """Advance dt_us, set every key's travel (0.0-1.0), scan once, run the layout."""
    T_US[0] += dt_us
    now[0] = T_US[0]
    for k in range(N_KEYS):
        adc = REST + int(800 * travel.get(k, 0.0))
        b.uc.mem_write(S["adc_values"] + 2 * k, struct.pack("<H", 4095 - adc))
        b.uc.mem_write(S["key_matrix"] + k * KS, struct.pack("<H", adc))  # EMA settled
    b.shadow[0xE0001004] = (T_US[0] * (F_CPU // 1_000_000)) & 0xFFFFFFFF
    b.w32(S["uwTick"], T_US[0] // 1000)
    b.run(S["matrix_scan"], count=2_000_000, reset_sp=False)
    b.run(S["layout_task"], count=600_000, reset_sp=False)


def distance(k):
    return b.uc.mem_read(S["key_matrix"] + k * KS + 6, 1)[0]


def pressed(k):
    return b.uc.mem_read(S["key_matrix"] + k * KS + 9, 1)[0] == 1


def ramp(keys, to, ms, hold_ms=0, frm=0.0):
    """Move keys linearly from frm to `to` over ms; returns the distance each key first pressed at."""
    first = {}
    steps = max(1, int(ms * 4))
    for i in range(1, steps + 1):
        t = frm + (to - frm) * i / steps
        step({k: t for k in keys})
        for k in keys:
            if pressed(k) and k not in first:
                first[k] = distance(k)
    for _ in range(int(hold_ms * 4)):
        step({k: to for k in keys})
    return first


def ap():
    """Actuation point of key A in profile 0 (keyboard.json default)."""
    return 116


# 3. Intent Trigger on A: a fast press fires well above the firm point, a slow
# sink waits for it; a plain key (W) fires at the firm point either way
b.restore(snap)
for _ in range(20):
    step({})
fast = ramp([A, W], 0.7, 6)                          # 0.7 of travel in 6 ms
assert fast[A] < ap() // 2, f"fast press on A fired at {fast[A]}"
assert fast[W] >= ap(), f"plain key fired at {fast[W]}"
ramp([A, W], 0.0, 30, frm=0.7)
assert not pressed(A) and not pressed(W)
slow = ramp([A], 0.7, 600)
assert ap() <= slow[A] <= ap() + 4, f"slow sink on A fired at {slow[A]}"
print(f"3 Intent Trigger: fast press fired at travel {fast[A]} (firm point {ap()}), "
      f"slow sink at {slow[A]}; a plain key at {fast[W]}")

# 4. Ultra Click on D: on a steady deliberate press (0.7 of travel in 60 ms)
# it fires right at 0.10 mm; Intent Trigger with its point at 40 fires at 40
b.restore(snap)
set_keys(0, A, [[F_INTENT | F_PRINT, 0, 0, 6, 40, 8]])
for _ in range(20):
    step({})
r = ramp([A, D], 0.7, 60)
assert 6 <= r[D] <= 8 and 40 <= r[A] <= 46, r
print(f"4 Ultra Click: fired at travel {r[D]} (0.10 mm = 6); Intent Trigger with point 40 at {r[A]}")

# 5. bump guard: 8 Intent keys moving fast at once fire only at the firm point
b.restore(snap)
set_keys(0, 45, [[F_INTENT | F_PRINT, 0, 0, 6, 8, 8]] * 8)
for _ in range(20):
    step({})
bump = ramp(BUMP_KEYS, 0.7, 6)
assert all(v >= ap() for v in bump.values()) and len(bump) == 8, bump
trips = struct.unpack("<H", command(INFO)[14:16])[0]
assert trips == 1, trips
ramp(BUMP_KEYS, 0.0, 30, frm=0.7)
for _ in range(200):                                  # 50 ms: the guard window ends
    step({})
alone = ramp([45], 0.7, 6)
assert alone[45] < ap() // 2, alone
print(f"5 bump guard: 8 keys knocked at once all waited for the firm point (trips {trips}); "
      f"one key alone afterwards fired at {alone[45]}")
set_keys(0, 45, [[F_PRINT, 0, 0, 6, 8, 8]] * 8)

# 6. dead zones: top zone hides a resting finger, bottom zone reads full
b.restore(snap)
step({W: 0.012})
raw_top = distance(W)
assert 1 <= raw_top <= 30, raw_top
set_keys(0, W, [[F_PRINT, 30, 40, 6, 8, 8]])
step({W: 0.012})
d_top = distance(W)
step({W: 0.9})
d_bottom = distance(W)
assert d_top == 0 and d_bottom == 255, (d_top, d_bottom)
set_keys(0, W, [[F_PRINT, 0, 0, 6, 8, 8]])
print(f"6 dead zones: a resting finger at travel {raw_top} reads 0 with a top zone of 30; 0.9 of travel reads 255 with a bottom zone of 40")

# 7. Key Print with Intent Trigger: record, read stats and suggestions, apply
b.restore(snap)
command(KEY_PRINT, 1)
for _ in range(20):
    step({})
for i in range(12):
    ramp([A], 0.8, 8, hold_ms=40)
    ramp([A], 0.0, 8, frm=0.8)
    for _ in range(40):
        step({})
command(KEY_PRINT, 0)
out = command(KP_STATS, A)
strokes, depth, sd, down, up, wobble, hold4, ifires, shallow = struct.unpack("<HBBBBBBBB", out[1:11])
assert strokes == 12 and ifires == 12 and shallow == 0, (strokes, ifires, shallow)
out = command(KP_SUGGEST, A)
okflag, sug = out[1], list(out[2:9])
assert okflag == 1 and sug[6] & 1, (okflag, sug)          # Ultra Click ok on a steady key
before = bytes(b.uc.mem_read(b.r32(S["eeconfig"]), 1))   # make sure eeconfig is readable
bitmap = bytearray(9)
bitmap[A // 8] |= 1 << (A % 8)
out = command(KP_APPLY, 0, *bitmap, 1)
assert out[1] == 1, out[1]
k = soul_key(0, A)
assert k[0] & F_INTENT and k[3:6] == sug[3:6], (k, sug)
print(f"7 Key Print: 12 strokes, depth {depth}, down {down} / up {up} units/ms, 12 intent fires, "
      f"0 shallow; suggests actuation {sug[0]}, RT {sug[1]}/{sug[2]}, intent {sug[3]}/{sug[4]}/{sug[5]}, "
      "Ultra Click ok; applied on the board")

# 8. SOCD with Intent Trigger: A/D overlaps recorded, Null Bind written from
# the advice, then holding A and flicking D lets D win at once
b.restore(snap)
set_keys(0, A, [[F_INTENT | F_PRINT, 0, 0, 6, 8, 8]])
set_keys(0, D, [[F_INTENT | F_PRINT, 0, 0, 6, 8, 8]])
command(KEY_PRINT, 1)
for _ in range(20):
    step({})
for i in range(10):
    # strafe A, then roll onto D while A is still down for ~10 ms, and back
    for k1, k2 in ((A, D), (D, A)):
        for j in range(1, 25):
            step({k1: min(0.8, j / 8)})
        for j in range(1, 41):
            step({k1: 0.8 if j <= 20 else max(0.0, 0.8 - (j - 20) / 8), k2: min(0.8, j / 8)})
        for _ in range(40):
            step({k2: 0.8})
        for j in range(1, 10):
            step({k2: max(0.0, 0.8 - j / 8)})
command(KEY_PRINT, 0)
out = command(PAIRS, 0)
changes, overlaps, ov_ms, gap_ms = struct.unpack("<HHHH", out[3:11])
advice = out[11]
assert out[1:3] == bytes([A, D]) and changes >= 8 and overlaps * 4 >= changes and advice == 1, \
    (list(out[1:12]))
out = command(APPLY_SOCD, 0, 0, 255)
assert out[1] == 1
ak = bytes(b.uc.mem_read(b.r32(S["eeconfig"]), 1))  # noqa: F841 (settings stay readable)
events.clear()
for _ in range(20):
    step({})
for _ in range(40):
    step({A: 0.8})                                     # hold A
t_flick = T_US[0]
for j in range(1, 13):
    step({A: 0.8, D: min(0.8, j / 8)})                 # flick D fast while A is held
seq = [(s, kc) for _, s, kc in events]
assert ("+", KC_A) in seq and ("+", KC_D) in seq and ("-", KC_A) in seq, seq
t_d = next(t for t, s, kc in events if s == "+" and kc == KC_D)
assert seq.index(("-", KC_A)) > seq.index(("+", KC_A)) and t_d - t_flick <= 1500, (seq, t_d - t_flick)
d_at = None
print(f"8 SOCD + Intent Trigger + Key Print: {changes} direction changes, {overlaps} overlaps of "
      f"~{ov_ms} ms -> advice 'last input wins', written as a Null Bind; holding A and flicking D "
      f"registered D {(t_d - t_flick) / 1000:.2f} ms into the flick and released A")

# 9. live view and factory reset
out = command(LIVE, A)
assert len(out) == 64
command(3)                                             # COMMAND_FACTORY_RESET
assert soul_key(0, A) == [F_PRINT, 0, 0, 6, 8, 8] and soul_key(0, D) == [F_PRINT, 0, 0, 6, 8, 8]
assert all(a >= 0x080E0000 for a in b.flash_writes), "flash write outside sector 11"
print("9 live view answers; factory reset puts the Soul settings back to defaults; still only sector 11 written")
print("all ok")

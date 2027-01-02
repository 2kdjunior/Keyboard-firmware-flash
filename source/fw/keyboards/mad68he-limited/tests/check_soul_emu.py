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
from unicorn.arm_const import UC_ARM_REG_PC, UC_ARM_REG_R0, UC_ARM_REG_R1  # noqa: E402

ELF = Path(sys.argv[1])
N_KEYS, N_PROFILES = 68, 4
A, D, W, S_KEY = 31, 33, 17, 32
BUMP_KEYS = list(range(45, 53))            # Z X C V B N M ,
KC_A, KC_D = 0x02, 0x05
SOUL_OFFSET = 12288
KS = 10                                    # sizeof(key_state_t)
REST, BOTTOM = 2000, 2800                  # inverted ADC levels
F_CPU = 168_000_000
GET_ACT, SET_ACT = 130, 131
INFO, GET_KEYS, SET_KEYS, KEY_PRINT, KP_STATS, KP_SUGGEST, KP_APPLY, PAIRS, RESET, APPLY_SOCD, LIVE, \
    SOCD_STATE, SOCD_SET, SOCD_LIST = range(0xC0, 0xCE)
LP_GET, LP_SET, LP_RESET, QSTOP, UNFIRED, MULTI = range(0xCF, 0xD5)
KC_W, KC_S = 0x18, 0x14             # libhmk keycodes (HID usage - 2)
S_OFF, S_LAST, S_DEEPER, S_FIRST, S_SECOND, S_NEUTRAL = range(6)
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
V1_SIZE = 8 + 6 * N_KEYS * N_PROFILES + 8
LOWEST_AT = SOUL_OFFSET + V1_SIZE
QSTOP_AT = LOWEST_AT + N_PROFILES
MULTI_AT = QSTOP_AT + 2 * N_PROFILES
LEARNED_AT = MULTI_AT + 12 * N_PROFILES
V2_SIZE = V1_SIZE + 3 * N_PROFILES + 12 * N_PROFILES + 3 * N_KEYS
TOURN_AT = SOUL_OFFSET + V2_SIZE              # 2.07: Tournament mode, 1 byte (removed: always 0)
V3_SIZE = V2_SIZE + 1
SHADOW_AT = SOUL_OFFSET + V3_SIZE             # 2.08: neighbour shadow per profile
V4_SIZE = V3_SIZE + N_PROFILES
V5_SIZE = V4_SIZE + N_PROFILES + 1 + 1 + 24     # 2.10: learn, 1 unused byte, usb_speed, reserved
LEARN_AT = SOUL_OFFSET + V4_SIZE
assert magic == 0x4C554F53 and version == 5 and size == V5_SIZE, (hex(magic), version, size)
assert b.uc.mem_read(WL + TOURN_AT, 1)[0] == 0
assert list(b.uc.mem_read(WL + SHADOW_AT, N_PROFILES)) == [1] * N_PROFILES
assert list(b.uc.mem_read(WL + QSTOP_AT, 2 * N_PROFILES)) == [0] * N_PROFILES + [40] * N_PROFILES
assert list(b.uc.mem_read(WL + MULTI_AT, 12 * N_PROFILES)) == [255] * 12 * N_PROFILES
assert list(b.uc.mem_read(WL + LOWEST_AT, N_PROFILES)) == [0] * N_PROFILES
# 2.08: the learned speed byte is a step on the speed ladder; home keys (W A
# S D, Shift, Ctrl, Space) start on step 2 (6 units/ms), the others on step 4
HOME_KEYS = {17, 31, 32, 33, 44, 58, 61}
LEARNED_DEFAULT = [x for k in range(N_KEYS) for x in ([2, 38, 0] if k in HOME_KEYS else [4, 38, 0])]
assert list(b.uc.mem_read(WL + LEARNED_AT, 3 * N_KEYS)) == LEARNED_DEFAULT
DEFAULT_SOUL = [F_INTENT | F_PRINT, 0, 0, 6, 8, 8]
assert all(soul_key(p, k) == DEFAULT_SOUL for p in range(N_PROFILES) for k in range(N_KEYS))
pairs = list(b.uc.mem_read(WL + SOUL_OFFSET + 8 + 6 * N_KEYS * N_PROFILES, 8))
assert pairs == [A, D, W, S_KEY, 255, 255, 255, 255], pairs
assert all(a >= 0x080E0000 for a in b.flash_writes), "flash write outside sector 11"
out = command(INFO)
assert out[1:5] == b"SOUL" and list(out[5:9]) == [5, N_KEYS, N_PROFILES, 4] and out[17] == 6 and out[21] == 1 \
    and out[22] == 1 and out[23] == 0, list(out[:24])


def actuations(profile):
    acts = []
    for off in range(0, N_KEYS, 15):
        out = command(GET_ACT, profile, off)
        for i in range(min(15, N_KEYS - off)):
            acts.append(list(out[1 + 4 * i: 5 + 4 * i]))
    return acts


assert all(a == [116, 11, 11, 0] for p in range(N_PROFILES) for a in actuations(p)), actuations(0)[:3]
print("1 first boot: Soul settings at 12 KB with defaults (Rapid Trigger 11/11 AND Intent Trigger "
      "and Key Print on every key, every profile), pairs A/D and W/S, only sector 11 written; "
      "INFO answers (Ultra Click point 6 = 0.10 mm)")


def set_plain(profile=0):
    """Every key back to a plain actuation point (no Rapid Trigger, no Intent Trigger)."""
    for off in range(0, N_KEYS, 15):
        n = min(15, N_KEYS - off)
        command(SET_ACT, profile, off, n, *([116, 0, 0, 0] * n))
    for off in range(0, N_KEYS, 9):
        n = min(9, N_KEYS - off)
        set_keys(profile, off, [[F_PRINT, 0, 0, 6, 8, 8]] * n)


# matrix_init is skipped above: the travel curve it loads (3.0) is still needed
if "matrix_curve_load" in S:
    b.run(S["matrix_curve_load"], count=200_000)
snap_defaults = b.snapshot()
# The tests below start from plain keys and turn on only what each one tests
set_plain()
assert soul_key(0, 5)[0] == F_PRINT and actuations(0)[5] == [116, 0, 0, 0]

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
# The spike gate's last two raw readings (2.08), when the build has it
GATE = [S[n] for n in ("raw_prev", "raw_prev2") if n in S]
MF2 = S.get("mf2_key")                      # (3.0) key filter 2: mf2_key_t, 8 bytes a key


TREND = {}                                  # key -> [filtered, trend], 1/16 counts


def filter_trend(k, adc):
    """The trend key filter 2 (matrix_filter2.h, mf2_step, a quiet key's level of
    32) has for a key that moves like this one: how fast it goes"""
    f, was = TREND.get(k, (REST * 16, 0))
    err = adc * 16 - f
    t = max(-128, min(127, was + (err - was >> 2)))
    TREND[k] = (f + err * min(64, 8 + 2 * max(0, min(abs(t), abs(was)) - 32)) // 64, t)
    return t


def filter_settled(k, adc):
    """The key filter right at this value, with the trend of a key that moves (or
    lies still) like this one. (Round 9: without the trend every key looked as if
    it had stopped, and one that has stopped does not press early any more.)"""
    b.uc.mem_write(S["key_matrix"] + k * KS, struct.pack("<H", adc))
    for gate in GATE:                       # (2.08) and the spike gate on the same line
        b.uc.mem_write(gate + 2 * k, struct.pack("<H", adc))
    if MF2:
        b.uc.mem_write(MF2 + 8 * k, struct.pack(
            "<IbBB", adc << 20 | adc << 4, max(-128, min(127, filter_trend(k, adc) * 4 // 3)), 0, 0))


def step(travel: dict, dt_us=250):
    """Advance dt_us, set every key's travel (0.0-1.0), scan once, run the layout."""
    T_US[0] += dt_us
    now[0] = T_US[0]
    for k in range(N_KEYS):
        adc = REST + int(800 * travel.get(k, 0.0))
        b.uc.mem_write(S["adc_values"] + 2 * k, struct.pack("<H", 4095 - adc))
        filter_settled(k, adc)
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


# matrix_init is skipped, and this harness writes the rest records itself.
# Rest-trust stays off until every key has rested for 400 ms. Latch that
# here, then put the key records back: 400 ms of scans moves Ultra Click
# by a few counts, and the play checks were written against the records
# above. The rest-trust check restarts trust on its own.
if "soul_rest_trusted" in S:
    play = b.snapshot()
    t0, n0 = T_US[0], now[0]
    for _ in range(420 * 4):
        step({})
    b.run(S["soul_rest_trusted"], count=20_000)
    assert b.reg(UC_ARM_REG_R0) & 0xFF, "rest did not become trusted after the keys rested"
    b.restore(play)
    T_US[0], now[0] = t0, n0
    b.uc.mem_write(S["trusted"], b"\x01")
    snap = b.snapshot()
    b.restore(snap_defaults)
    b.uc.mem_write(S["trusted"], b"\x01")
    snap_defaults = b.snapshot()
    b.restore(snap)


# 3. Intent Trigger on A: a fast press fires well above the firm point, a slow
# sink waits for it; a plain key (W) fires at the firm point either way
b.restore(snap)
for _ in range(20):
    step({})
fast = ramp([A, W], 0.7, 6)                          # 0.7 of travel in 6 ms
# 2.08: the confirmation is time-based (480 us), so at these 250 us steps it
# takes 3 samples (2.07 took 2): 62 here against 45 in 2.07. At the real scan
# rate (~650 us) both fire at the same travel.
assert fast[A] < ap() * 6 // 10, f"fast press on A fired at {fast[A]}"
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
# (2.08: speed over 1.5 ms and 480 us of confirmation, so at these 250 us
# steps a ~9 units/ms press fires at about 14; 2.07 took 7 here. At the real
# ~650 us scan both fire at the same travel)
assert 6 <= r[D] <= 16 and 40 <= r[A] <= 46, r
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
assert alone[45] < ap() * 6 // 10, alone  # (2.08: see test 3)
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
okflag, sug = out[1], list(out[2:11])
assert okflag == 1 and sug[6] & 1, (okflag, sug)          # Ultra Click ok on a steady key
assert sug[7] < 6 and sug[7] < sug[4], sug                 # top dead zone below 0.10 mm and the intent point
assert (2 <= sug[8] <= 6) if depth >= 235 else sug[8] == 0, (depth, sug)   # bottom zone only for keys pressed to the floor
out2 = command(KP_SUGGEST, A + 1)                       # next packet start: 6 keys per packet
assert out2[1] == 0 and out2[2] == 73, list(out2[:12])
before = bytes(b.uc.mem_read(b.r32(S["eeconfig"]), 1))   # make sure eeconfig is readable
bitmap = bytearray(9)
bitmap[A // 8] |= 1 << (A % 8)
out = command(KP_APPLY, 0, *bitmap, 1)
assert out[1] == 1, out[1]
k = soul_key(0, A)
assert k[0] & F_INTENT and k[3:6] == sug[3:6] and k[1:3] == [0, 0] and not k[0] & F_ULTRA, (k, sug)
# Auto optimise: also the dead zones and Ultra Click where it suits
out = command(KP_APPLY, 0, *bitmap, 1 | 2 | 4)
k = soul_key(0, A)
assert out[1] == 1 and k[0] & F_ULTRA and k[1:3] == sug[7:9], (k, sug)
print(f"7 Key Print: 12 strokes, depth {depth}, down {down} / up {up} units/ms, 12 intent fires, "
      f"0 shallow; suggests actuation {sug[0]}, RT {sug[1]}/{sug[2]}, intent {sug[3]}/{sug[4]}/{sug[5]}, "
      f"Ultra Click ok, dead zones {sug[7]}/{sug[8]}; applied on the board (Auto optimise also wrote the dead zones and Ultra Click)")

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
assert soul_key(0, A) == DEFAULT_SOUL and soul_key(0, D) == DEFAULT_SOUL
assert actuations(0)[A] == [116, 11, 11, 0]
assert all(a >= 0x080E0000 for a in b.flash_writes), "flash write outside sector 11"
print("9 live view answers; factory reset puts the Soul settings back to defaults; still only sector 11 written")

# 10. out-of-box defaults: Rapid Trigger and Intent Trigger together on A.
# A fast press fires at the shallow intent point, a SLOW rise of about 0.2 mm
# lets go (Rapid Trigger needs no speed), a slow push back down presses again,
# and a slow sink from the top still waits for the firm point.
b.restore(snap_defaults)
for k in range(N_KEYS):
    b.uc.mem_write(S["key_matrix"] + k * KS, struct.pack("<HHH", REST, REST, BOTTOM))
for _ in range(20):
    step({})
fired = ramp([A], 0.7, 6)[A]
assert fired < ap() * 6 // 10, f"fast press fired at {fired}"  # (2.08: see test 3)
ramp([A], 0.7, 0, hold_ms=20, frm=0.7)
deep = distance(A)
let_go = None
for i in range(1, 2001):                            # rise 0.2 of travel over 500 ms
    step({A: 0.7 - 0.2 * i / 2000})
    if not pressed(A):
        let_go = distance(A)
        break
# (2.09 hold guard: the key has been down over 0.15 s by then, so a slow rise
# lets go after 0.25 mm = 16 units, not after rt_up)
assert let_go is not None and deep - 18 <= let_go <= deep - 16, (deep, let_go)
for j in range(i + 1, 2001):                        # finish the slow rise
    step({A: 0.7 - 0.2 * j / 2000})
assert not pressed(A)
low = distance(A)
again = None
for i in range(1, 1001):                            # push down slowly again
    step({A: 0.5 + 0.1 * i / 1000})
    if pressed(A):
        again = distance(A)
        break
assert again is not None and low + 10 <= again <= low + 14, (low, again)
ramp([A], 0.0, 30, frm=0.7)
assert not pressed(A)
slow = ramp([A], 0.7, 600)[A]
assert ap() <= slow <= ap() + 4, f"slow sink fired at {slow}"
print(f"10 defaults, Rapid Trigger + Intent Trigger on A: fast press fired at {fired} (firm point "
      f"{ap()}); a slow rise let go at {let_go} (deepest {deep}); a slow push re-pressed at {again} "
      f"(from {low}); a slow sink from the top waited for the firm point ({slow})")
# 11. SOCD on any two keys with a chosen priority (W then S)
b.restore(snap)
T_US[0] = 10_000_000                                  # the clock as it was at the snapshot


def socd_set(a, bk, mode, replace=0):
    out = command(SOCD_SET, 0, a, bk, mode, replace)
    return out[1], (out[2], out[3])


def socd_list():
    pairs, off = [], 0
    while True:
        out = command(SOCD_LIST, 0, off)
        pairs += [tuple(out[3 + 3 * i: 6 + 3 * i]) for i in range(out[2])]
        off += out[2]
        if off >= out[1] or not out[2]:
            return pairs


def hold_w_press_s():
    """Hold W, then press S while W is held; returns which of W/S are registered."""
    events.clear()
    for _ in range(20):
        step({})
    for _ in range(40):
        step({W: 0.8})
    for j in range(1, 41):
        step({W: 0.8, S_KEY: min(0.8, j / 8)})
    down = set()
    for _, sgn, kc in events:
        (down.add if sgn == "+" else down.discard)(kc)
    for _ in range(40):
        step({})
    return {"W": KC_W in down, "S": KC_S in down}


# (keys without an advanced key register through an inlined path the hook
# cannot see, so only SOCD keys are watched here)
assert socd_set(W, S_KEY, S_FIRST) == (0, (255, 255))
assert socd_list() == [(W, S_KEY, S_FIRST)], socd_list()
first = hold_w_press_s()
assert first == {"W": True, "S": False}, first
assert socd_set(W, S_KEY, S_SECOND)[0] == 0 and socd_list() == [(W, S_KEY, S_SECOND)]
second = hold_w_press_s()
assert second == {"W": False, "S": True}, second
assert socd_set(W, S_KEY, S_NEUTRAL)[0] == 0
neutral = hold_w_press_s()
assert neutral == {"W": False, "S": False}, neutral
assert socd_set(W, S_KEY, S_LAST)[0] == 0
last = hold_w_press_s()
assert last == {"W": False, "S": True}, last
st = command(SOCD_STATE, 0)
assert list(st[4:7]) == [W, S_KEY, S_LAST], list(st[1:13])
# the same pair picked the other way round: S first, W second
assert socd_set(S_KEY, W, S_FIRST)[0] == 0 and socd_list() == [(S_KEY, W, S_FIRST)]
assert list(command(SOCD_STATE, 0)[4:7]) == [W, S_KEY, S_SECOND], "Key Print pair W/S sees S as 'second key'"
assert hold_w_press_s() == {"W": False, "S": True}
# a key can only be in one pair: W with A clashes with S/W unless replaced
r, clash = socd_set(W, A, S_LAST)
assert r == 1 and set(clash) == {S_KEY, W}, (r, clash)
assert socd_list() == [(S_KEY, W, S_FIRST)], "nothing changed on a clash"
assert socd_set(W, A, S_LAST, replace=1)[0] == 0 and socd_list() == [(W, A, S_LAST)], socd_list()
assert socd_set(D, 61, S_DEEPER)[0] == 0 and len(socd_list()) == 2
assert socd_set(W, A, S_OFF)[0] == 0 and socd_list() == [(D, 61, S_DEEPER)]
assert socd_set(W, W, S_LAST)[0] == 4 and socd_set(W, 99, S_LAST)[0] == 4 and socd_set(W, A, 7)[0] == 4
# fill every free advanced key slot: then a new pair has no room
free = [k for k in range(N_KEYS) if k not in (D, 61)]
results = [socd_set(free[i], free[i + 1], S_LAST)[0] for i in range(0, 64, 2)]
assert results == [0] * 31 + [3], results
assert len(socd_list()) == 32
out = command(SOCD_LIST, 0, 20)
assert out[1] == 32 and out[2] == 12
assert all(a >= 0x080E0000 for a in b.flash_writes), "flash write outside sector 11"
print(f"11 SOCD on two picked keys: W first -> {first}, S second -> {second}, neutral -> {neutral}, "
      f"last input -> {last}; picked the other way round it still reads right; a clash is reported "
      f"(and replaced only when asked); bad keys refused; 32 pairs fill every slot, the 33rd is refused")

print("all ok")

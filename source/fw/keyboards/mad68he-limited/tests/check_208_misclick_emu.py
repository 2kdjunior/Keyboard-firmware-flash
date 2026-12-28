"""Soul 68 HE in Unicorn, on the real build: the misclick fixes of 2.08.

usage: python check_208_misclick_emu.py firmware.elf   (raw.bin next to it)

Uses the helpers of check_207_keys_emu.py (the key simulation of
check_soul_emu.py, 250 us steps) and checks:
28 INFO byte 24 = 1 (2.08), settings version 4 with the shadow switches on
29 command 0xB2: neighbour shadow switch per profile, get / set / refusals,
   the board knows its key positions
30 neighbour shadow in play (Lowest point mode on): a hard press on G drags
   T and H along at 12% of its travel. Shadow off: T and H fire. Shadow on:
   they do not, G still fires early, the held-back count goes up. A SOCD pair
   (G/H) is never shadowed. Seven keys moving: with the shadow on the dragged
   keys do not trip the bump guard; off, the guard trips
31 misclick: command 0xB1 marks the last key that fired early (one ladder step
   stricter), only once; the misclick key (0xF9) on the keymap marks the key
   before it, not itself; nothing after 2 s; a key given by number; with
   Lowest point mode off an Intent Trigger key's own speed limit goes up
   (not while learning is locked); the new step is saved with what Lowest point mode learns (3 s still)
32 command 0xD6: per-key rest / bottom-out, idle noise (peak-to-peak and
   standard deviation x10) of a jittering key, the deepest movement that did
   not press; reset; refusals
33 settings from 2.07 (version 3) and 2.06 (version 2, also the 2.07 update
   cut short: version 2 with the version 3 size) become version 4: learned
   speed limits become ladder steps, the old Tournament mode byte cleared,
   shadow on, everything else kept; 2.08 / 2.09 (version 4) steps kept
34 the v3 -> v4 update cut short (power lost half way and just before the
   end): the next start finds the old settings and does it again, same result
"""
import struct
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_207_keys_emu.py").read_text()
exec(compile(_src[: _src.index("# 17.")], str(_here / "check_207_keys_emu.py"), "exec"))

MISCLICK, SHADOW, NOISE = 0xB1, 0xB2, 0xD6
SP_MISCLICK = 0xF9
G, H, T_KEY, Y_KEY, V_KEY, B_KEY, F_KEY = 35, 36, 20, 21, 48, 49, 34
LP_STEPS = [4, 5, 6, 7, 8, 8, 10, 10, 12]            # ladder step -> units/ms
LP_CONFIRM = [480] * 5 + [980] * 2 + [1480] * 2     # ladder step -> confirmation us

# 28. INFO and the settings layout
out = command(INFO)
assert out[5] == 5 and out[24] >= 1, list(out[:25])
magic, version, size = struct.unpack("<IHH", bytes(b.uc.mem_read(WL + SOUL_OFFSET, 8)))
assert version == 5 and size == V5_SIZE, (version, size)
assert list(b.uc.mem_read(WL + SHADOW_AT, N_PROFILES)) == [1] * N_PROFILES
print(f"28 INFO byte 24 = 1, settings version 5 ({V5_SIZE} bytes, shadow switches at "
      f"+{SHADOW_AT - SOUL_OFFSET}, on in every profile)")


# 29. command 0xB2
def shadow(profile, on=None, expect=True):
    if on is None:
        return command(SHADOW, profile, 0, expect=expect)
    return command(SHADOW, profile, 1, int(on), expect=expect)


b.restore(snap)
o = shadow(0)
assert o[1] == 0b1111 and o[4] == 1, list(o[:5])
held0 = struct.unpack("<H", o[2:4])[0]
command(SHADOW, 4, 0, expect=False)                  # no profile 4
command(SHADOW, 0, 2, expect=False)                  # bad operation
command(SHADOW, 0, 1, 2, expect=False)               # bad value
o = shadow(2, False)
assert o[1] == 0b1011 and b.uc.mem_read(WL + SHADOW_AT + 2, 1)[0] == 0
o = shadow(2, True)
assert o[1] == 0b1111 and b.uc.mem_read(WL + SHADOW_AT + 2, 1)[0] == 1
print("29 0xB2: shadow on in all 4 profiles, switched off / on in profile 2 (saved), "
      "profile 4 / bad operation / bad value refused, key positions known (out[4] = 1)")


# 30. the shadow in play
def idle(ms):
    for _ in range(int(ms * 4)):
        step({})


def knock(followers, frac=0.12, ms=3, to=0.3):
    """G pressed hard (0.3 of travel, near the bottom, in 3 ms), `followers`
    dragged along at `frac` of its travel (fast enough to fire on their own:
    they do with the shadow off); held, let go. Returns the keys that pressed and the
    travel G fired at."""
    fired, g_at = set(), None
    n = int(ms * 4)
    for i in range(1, n + 1):
        t = to * i / n
        step({G: t, **{k: t * frac for k in followers}})
        for k in [G] + followers:
            if pressed(k):
                fired.add(k)
                if k == G and g_at is None:
                    g_at = distance(G)
    for _ in range(40):
        step({G: to, **{k: to * frac for k in followers}})
        fired |= {k for k in followers if pressed(k)}
    for i in range(1, 33):
        t = to * (1 - i / 32)
        step({G: t, **{k: t * frac for k in followers}})
    idle(60)                                         # the bump window ends
    return fired, g_at


def trips():
    return struct.unpack("<H", command(INFO)[14:16])[0]


b.restore(snap)
assert command(LP_SET, 0, 1)[1] == 1                 # Lowest point mode: every key early
# Echo Guard (2.11) holds the same dragged keys back by its own rule: off
# here, so that the shadow alone is judged (check_211_echo_emu.py has it on)
command(0xB8, 0, 1, 0)
idle(10)
shadow(0, False)
off_fired, off_g = knock([T_KEY, H])
shadow(0, True)
on_fired, on_g = knock([T_KEY, H])
held = struct.unpack("<H", shadow(0)[2:4])[0]
assert {T_KEY, H} <= off_fired, off_fired
assert on_fired == {G} and on_g is not None, (on_fired, on_g)
assert held >= held0 + 1, (held0, held)
# a SOCD pair is never shadowed
socd_set(G, H, S_LAST)
pair_fired, _ = knock([T_KEY, H])
assert H in pair_fired and T_KEY not in pair_fired, pair_fired
socd_set(G, H, S_OFF)
# seven keys moving at once: the dragged ones do not count for the bump guard
six = [F_KEY, H, T_KEY, Y_KEY, V_KEY, B_KEY]
t0 = trips()
on6, on6_g = knock(six)
t1 = trips()
shadow(0, False)
off6, off6_g = knock(six)
t2 = trips()
shadow(0, True)
assert on6 == {G} and t1 == t0, (on6, on6_g, t0, t1)
assert t2 == t1 + 1, (t1, t2, off6, off6_g)
print(f"30 shadow: G hard + T, H at 12% -> off {sorted(off_fired)} fired, on only G "
      f"(at travel {on_g}), held back {held - held0}; G/H as a SOCD pair -> H fires; 6 keys "
      f"dragged: on -> no bump trip, only G fired (at {on6_g}); off -> bump trips, {sorted(off6)} fired")


# 31. misclick
def learned(k):
    return list(b.uc.mem_read(S["soul_lp_learned"] + 3 * k, 3))


def misclick(key=255, expect=True):
    out = command(MISCLICK, key, expect=expect)
    return out[1], out[2], out[3]


def tap(k, hold_ms=60):
    """A real press that fires early: about 28 units/ms (faster and the first
    scan is already past Lowest point mode's firm point, 38), held 60 ms."""
    ramp([k], 0.3, 10, hold_ms=hold_ms)
    ramp([k], 0.0, 8, frm=0.3)
    idle(20)


b.restore(snap)
assert command(LP_SET, 0, 1)[1] == 1
idle(10)
assert misclick() == (255, 0, 0)                     # nothing fired yet
misclick(N_KEYS, expect=False)
step_t = learned(T_KEY)[0]
tap(T_KEY)
got = misclick()
assert got == (T_KEY, 1, step_t + 1), (got, step_t)
assert learned(T_KEY)[0] == step_t + 1
assert misclick()[0] == 255, "marked twice"
# the misclick key on the keymap marks the key before it, not itself
command(SET_KEYMAP, 0, 0, PF_KEY, 1, SP_MISCLICK)
step_e, step_pf = learned(E)[0], learned(PF_KEY)[0]
tap(E)
tap(PF_KEY)
assert learned(E)[0] == step_e + 1 and learned(PF_KEY)[0] == step_pf, (learned(E), learned(PF_KEY))
assert not report(), report()                        # it sends nothing
# more than 2 s later: nothing
tap(Y_KEY)
step({}, dt_us=2_100_000)
assert misclick()[0] == 255
k5 = learned(5)[0]
assert misclick(5) == (5, 1, k5 + 1)
# saved with what Lowest point mode learns, once the keys are still 3 s
at = WL + LEARNED_AT + 3 * T_KEY
assert b.uc.mem_read(at, 1)[0] == step_t
step({}, dt_us=2_000_000)
step({}, dt_us=2_000_000)
assert b.uc.mem_read(at, 1)[0] == step_t + 1 and b.uc.mem_read(WL + LEARNED_AT + 3 * E, 1)[0] == step_e + 1
# Lowest point mode off: an Intent Trigger key's own speed limit goes up
assert command(LP_SET, 0, 0)[1] == 0
set_keys(0, T_KEY, [[F_INTENT | F_PRINT, 0, 0, 6, 8, 8]])
idle(10)
tap(T_KEY)
got = misclick()
assert got == (T_KEY, 2, 7) and soul_key(0, T_KEY)[3] == 7, (got, soul_key(0, T_KEY))
# Learning locked: no change to the key's own Intent speed either (round 3,
# SYNTHESIS-FIXES #8: only Lowest point mode's step was held)
b.uc.mem_write(WL + LEARN_AT, b"\x01")
got = misclick(T_KEY)
assert got == (255, 0, 0) and soul_key(0, T_KEY)[3] == 7, (got, soul_key(0, T_KEY))
b.uc.mem_write(WL + LEARN_AT, b"\x00")
print(f"31 misclick: 0xB1 marks T (step {step_t} -> {step_t + 1}: {LP_STEPS[step_t]} -> "
      f"{LP_STEPS[step_t + 1]} units/ms, confirm {LP_CONFIRM[step_t]} -> {LP_CONFIRM[step_t + 1]} us), once; the 0xF9 key marks E (not itself) and sends nothing; "
      f"nothing after 2 s; key 5 by number; saved after 3 s still; Lowest point off -> T's own "
      f"Intent speed 6 -> 7, none while learning is locked")


# 32. command 0xD6
def noise(offset):
    out = command(NOISE, 0, offset)
    return out[1], [struct.unpack("<HHBBBB", bytes(out[2 + 8 * i:10 + 8 * i])) for i in range(out[1])]


b.restore(snap)
assert command(NOISE, 1)[1] == 0
command(NOISE, 0, N_KEYS, expect=False)
command(NOISE, 3, expect=False)                      # (2 stops "Check my keys" since r9)
for i in range(1600):                                # 400 ms: T jitters 0 / +4 ADC counts
    step({T_KEY: (i % 2) * 4.5 / 800})
n, keys = noise(14)
assert n == 7, n
rest, bottom, p2p, sd10, deep, zero = keys[T_KEY - 14]
assert (rest, bottom) == (REST, BOTTOM) and p2p == 4 and 19 <= sd10 <= 21 and zero == 0, keys[T_KEY - 14]
assert keys[0][2:5] == (0, 0, 0), keys[0]           # key 14: still
ramp([T_KEY], 0.05, 30)                              # about 0.6 mm, slow: no press
ramp([T_KEY], 0.0, 30, frm=0.05)
idle(80)
_, keys = noise(14)
# (3.0: a quiet key's noise is taken every 8th scan, so the first counts of so
# slow a finger still get in: at most a quarter of its 40)
assert 36 <= keys[T_KEY - 14][4] <= 44 and 4 <= keys[T_KEY - 14][2] <= 10, keys[T_KEY - 14]
deep_t = keys[T_KEY - 14][4]
assert noise(63)[0] == N_KEYS - 63
command(NOISE, 1)
assert noise(14)[1][T_KEY - 14][2:5] == (0, 0, 0)
print(f"32 0xD6: T jittering 0/+4 counts -> rest {rest}, bottom {bottom}, peak-to-peak {p2p}, "
      f"sd x10 {sd10}; a 0.6 mm movement that did not press -> deepest {deep_t}; reset clears; "
      "7 keys a packet, last packet 5; bad offset / operation refused")

# 33. migrations
LEARNED_V3 = {0: [9, 38, 0], 1: [12, 40, 1], 2: [4, 38, 0], 3: [255, 255, 255], 17: [6, 38, 0], 20: [10, 50, 2]}
LEARNED_V4 = {0: [5, 38, 0], 1: [8, 40, 1], 2: [0, 38, 0], 3: [4, 38, 0], 17: [2, 38, 0], 20: [6, 50, 2]}


def old_settings(version, size, tourn, learned=LEARNED_V3):
    b.restore(snap)
    set_keys(1, 7, [[F_ULTRA, 3, 2, 9, 12, 10]])
    command(QSTOP, 2, 1, 0b11, 55)
    for k, v in learned.items():
        b.uc.mem_write(WL + LEARNED_AT + 3 * k, bytes(v))
    b.uc.mem_write(WL + TOURN_AT, bytes([tourn]))
    b.uc.mem_write(WL + SHADOW_AT, b"\x5a" * N_PROFILES)   # whatever was there
    b.uc.mem_write(WL + SOUL_OFFSET + 4, struct.pack("<HH", version, size))
    b.run(S["soul_init"], count=5_000_000)
    magic, v, sz = struct.unpack("<IHH", bytes(b.uc.mem_read(WL + SOUL_OFFSET, 8)))
    assert magic == 0x4C554F53 and v == 5 and sz == V5_SIZE, (version, size, v, sz)
    assert bytes(b.uc.mem_read(WL + LEARN_AT, N_PROFILES + 26)) == bytes(N_PROFILES + 26)
    for k, want in LEARNED_V4.items():
        got = list(b.uc.mem_read(WL + LEARNED_AT + 3 * k, 3))
        assert got == want, (version, size, k, got, want)
    assert list(b.uc.mem_read(WL + SHADOW_AT, N_PROFILES)) == [1] * N_PROFILES
    assert soul_key(1, 7) == [F_ULTRA, 3, 2, 9, 12, 10], soul_key(1, 7)
    assert list(command(QSTOP, 2, 0)[1:3]) == [0b11, 55]
    assert command(INFO)[5] == 5
    return b.uc.mem_read(WL + TOURN_AT, 1)[0]


assert old_settings(3, V3_SIZE, 1) == 0
assert old_settings(2, V2_SIZE, 1) == 0
assert old_settings(2, V3_SIZE, 1) == 0
# 2.08/2.09 (v4) -> v5 (2.10): v4 holds the steps already, kept as they are
# (round 3, SYNTHESIS-FIXES #6: they were taken for limits, 5 -> 1, 8 -> 4)
assert old_settings(4, V4_SIZE, 1, LEARNED_V4) == 0
assert all(a >= 0x080E0000 for a in b.flash_writes), "flash write outside sector 11"
print("33 2.07 (v3) settings -> v4: speed limits 9/12/4/6/10 -> ladder steps 5/8/0/2/6, an erased "
      "key gets its default, the old Tournament mode byte cleared, shadow on, keys / Quick Stop kept; 2.06 (v2) and a "
      "cut-short 2.07 update (v2 header, v3 size) the same; 2.08 (v4) steps "
      "kept")

# 34. the update cut short, on a flash that erases (check_207_store_emu.py's model)
_store = (_here / "check_207_store_emu.py").read_text()
exec(compile(_store[: _store.index("# 1. first start")], str(_here / "check_207_store_emu.py"), "exec"))


def store(sector, cut_after=None):
    st = Store(ELF, sector, cut_after=cut_after)
    st.calls.pop(st.syms["migration_try_migrate"], None)
    st.calls[st.syms["wear_leveling_begin"]] = lambda bd: setattr(bd, "armed", True)
    return st


b0 = boot()
flat = b"".join(bytes(LEARNED_V3.get(k, [4, 38, 0])) for k in range(N_KEYS))
b0.wl_write(LEARNED_AT, flat[:120])
b0.wl_write(LEARNED_AT + 120, flat[120:])
b0.wl_write(TOURN_AT, [1, 0x5A, 0x5A, 0x5A, 0x5A])
b0.wl_write(SOUL_OFFSET + 4, struct.pack("<HH", 3, V3_SIZE))
old_image = b0.sector()
ref = boot(old_image)
c4 = ref.cache()
assert struct.unpack_from("<HH", c4, SOUL_OFFSET + 4) == (5, V5_SIZE)
assert list(c4[LEARNED_AT:LEARNED_AT + 6]) == LEARNED_V4[0] + LEARNED_V4[1] and c4[TOURN_AT] == 0
probe = store(old_image, cut_after=10 ** 9)
assert probe.boot() and probe.armed
full = probe.writes_armed
assert full > 8, full
cuts = []
for n in (full // 2, full - 1):
    cut = store(old_image, cut_after=n)
    cut.run(count=60_000_000)
    assert cut.writes_armed == n, (n, cut.writes_armed)
    half = cut.sector()
    again = boot(half)
    got = again.cache()
    assert got[SOUL_OFFSET:SOUL_OFFSET + V5_SIZE] == c4[SOUL_OFFSET:SOUL_OFFSET + V5_SIZE], \
        f"update cut after {n} of {full} words not redone"
    cuts.append(n)
print(f"34 v3 -> v4 update cut after {cuts} of {full} flash words: the next start finds the old "
      "settings (transaction left out) and updates again, same result as uninterrupted")
print("all ok")

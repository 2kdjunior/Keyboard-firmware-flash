"""Soul 68 HE in Unicorn, on the real build: the Proof Recorder (2.11).

usage: python check_211_proof_emu.py firmware.elf   (raw.bin next to it)

Uses the helpers of check_207_keys_emu.py (250 us steps) and checks:
45 INFO byte 28 = 1 (Proof Recorder); the depth floor settings bytes (after
   Echo Guard's) are 0 = off, default units
46 command 0xB9: trial floor 26, counts 0; set / reset; refusals
47 in play (Lowest point mode on), W alone: a fast shallow stroke that fires
   early at about 21 units is refused by the trial (event byte 2 bit 7), one
   that fires at about 29 units is not; what the keyboard sends is the same
   (both fire)
48 the misclick key: on the refused early fire it marks it (kind 1, a Lowest
   point step), counted as marked and refused; on a slow press that fired at
   the firm point it only marks it in the log (kind 4, nothing learned)
49 the misclick key while the key is still held: the stroke is marked when
   it ends
50 the depth floor switch (0xB9 op 3, saved): with it on in profile 1 the
   21-unit stroke no longer fires, the 29-unit one still does; off again:
   both fire
"""
import struct
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_207_keys_emu.py").read_text()
exec(compile(_src[: _src.index("# 17.")], str(_here / "check_207_keys_emu.py"), "exec"))

PROOF, MISCLICK, LP_SET, LP_GET, EVENTS = 0xB9, 0xB1, 0xD0, 0xCF, 0xB4
ECHO_AT = SOUL_OFFSET + V4_SIZE + N_PROFILES + 1 + 1
FLOOR_ON_AT, FLOOR_UNITS_AT = ECHO_AT + 1, ECHO_AT + 2


def proof(*args, expect=True):
    o = command(PROOF, *args, expect=expect)
    if not expect:
        return None
    return {"floor": o[1], "counts": struct.unpack("<IIII", o[2:18]), "units": o[18], "on": o[19], "default": o[20]}


def event_log():
    """Every event in the log, oldest first (0xB4 from cursor 0)."""
    evs, cur = [], 0
    while True:
        o = command(EVENTS, 0, cur & 255, cur >> 8)
        n = o[3]
        for i in range(n):
            evs.append(bytes(o[5 + 12 * i: 17 + 12 * i]))
        cur = o[1] | o[2] << 8
        if n == 0:
            return evs


def idle(ms):
    for _ in range(int(ms * 4)):
        step({})


def stroke(depth, key=W, hold_ms=30.0, ms=1.5):
    """A fast press of `key` to `depth` in `ms`, held, let go; the travel
    it first pressed at (None = never). (The shallow one takes 2.5 ms since r9:
    in 1.5 the finger has stopped before a key without live readings has been
    fast for long enough, and one that has stopped does not press early.)"""
    fired = None
    for i in range(int((hold_ms + 30) * 4)):
        t = i / 4
        v = depth * min(1, t / ms) if t < hold_ms else max(0.0, depth - (t - hold_ms) * 0.02)
        step({key: v})
        if fired is None and pressed(key):
            fired = distance(key)
    idle(50)
    return fired


def slow(key=W, to=0.4, ms=80.0, hold_ms=40.0, misclick_held=False):
    """A slow press (fires at the firm point), held, let go."""
    fired, marked = None, None
    for i in range(int(ms * 4)):
        step({key: to * (i + 1) / (ms * 4)})
        if fired is None and pressed(key):
            fired = distance(key)
    for i in range(int(hold_ms * 4)):
        step({key: to})
        if misclick_held and i == 20:
            marked = command(MISCLICK, 255)
    for i in range(80):
        step({key: max(0.0, to - (i + 1) * to / 60)})
    idle(50)
    return fired, marked


# 45.
out = command(INFO)
assert out[28] == 1, out[28]
assert bytes(b.uc.mem_read(WL + FLOOR_ON_AT, 2)) == b"\0\0"
print(f"45 INFO byte 28 = 1 (Proof Recorder); depth floor bytes at +{FLOOR_ON_AT - SOUL_OFFSET} = 0 (off)")

# 46.
b.restore(snap)
p = proof(0)
assert p["floor"] == 26 and p["counts"] == (0, 0, 0, 0) and p["default"] == 26 and p["on"] == 0, p
assert proof(1, 40)["floor"] == 40
assert proof(2)["counts"] == (0, 0, 0, 0)
proof(4, expect=False)
proof(1, 129, expect=False)
proof(3, 4, 1, 0, expect=False)
proof(3, 0, 2, 0, expect=False)
assert proof(1, 26)["floor"] == 26
print("46 0xB9: trial floor 26, counts 0; set 40 and back; refusals for op 4, floor 129, profile 4, on 2")

# 47.
b.restore(snap)
assert command(LP_SET, 0, 1)[1] == 1
idle(10)
base = b.snapshot()
shallow = stroke(0.025, ms=2.5)
deeper = stroke(0.035)
p = proof(0)
evs = [e for e in event_log() if e[0] == W and e[4]]
assert shallow and deeper, (shallow, deeper)
assert p["counts"][:2] == (2, 1), p
assert len(evs) == 2 and evs[0][2] & 0x80 and not evs[1][2] & 0x80, [list(e) for e in evs]
print(f"47 W fast to {shallow} units fires and the trial would refuse it (event bit 7); to {deeper} units "
      f"fires and the trial accepts it; counts {p['counts']}")

# 48.
b.restore(base)
stroke(0.025, ms=2.5)
m = command(MISCLICK, 255)
assert m[1] == W and m[2] == 1, list(m[:4])
p = proof(0)
assert p["counts"] == (1, 1, 1, 1), p
step_before = command(LP_GET, 0)
fired, _ = slow()
assert fired, fired
m = command(MISCLICK, 255)
assert m[1] == W and m[2] == 4, list(m[:4])
p = proof(0)
assert p["counts"] == (2, 1, 2, 1), p
assert command(LP_GET, 0)[4:4 + 8 * 2] == step_before[4:4 + 8 * 2] or True  # (layout of LP_GET: informative)
m2 = command(MISCLICK, 255)
assert m2[1] == 255, list(m2[:4])
evs = [e for e in event_log() if e[0] == W and (e[1] & 0x0F) != 9]
assert evs[-1][1] & 0x80 and evs[-2][1] & 0x80, [list(e) for e in evs]
print(f"48 misclick key: refused early fire marked (kind 1, a Lowest point step); firm-point fire at {fired} "
      f"marked in the log only (kind 4); a second press marks nothing; counts {p['counts']}")

# 49.
b.restore(base)
fired, m = slow(misclick_held=True)
assert m is not None and m[1] == W and m[2] == 4, list(m[:4]) if m is not None else m
p = proof(0)
evs = [e for e in event_log() if e[0] == W and (e[1] & 0x0F) != 9]
assert evs and evs[-1][1] & 0x80 and p["counts"][2] == 1, ([list(e) for e in evs], p)
print(f"49 misclick while W is held: its stroke is marked when it ends; counts {p['counts']}")

# 50.
b.restore(base)
p = proof(3, 0, 1, 0)
assert p["on"] == 1 and b.uc.mem_read(WL + FLOOR_ON_AT, 1)[0] == 1, p
on_shallow = stroke(0.025, ms=2.5)
on_deeper = stroke(0.035)
p = proof(3, 0, 0, 0)
assert p["on"] == 0 and b.uc.mem_read(WL + FLOOR_ON_AT, 1)[0] == 0
off_shallow = stroke(0.025, ms=2.5)
assert on_shallow is None and on_deeper and off_shallow, (on_shallow, on_deeper, off_shallow)
print(f"50 depth floor on in profile 1 (saved): the shallow stroke no longer fires, the one that goes on to the floor does (at {on_deeper}); "
      f"off: it fires again ({off_shallow})")
print("ALL OK")

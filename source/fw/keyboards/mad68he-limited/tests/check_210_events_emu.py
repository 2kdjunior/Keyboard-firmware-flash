"""Soul 68 HE in Unicorn, on the real build: the event log of 2.10.

usage: python check_210_events_emu.py firmware.elf   (raw.bin next to it)

Uses the key simulation of check_207_keys_emu.py (250 us steps) and checks:
40 cost: instructions per matrix_scan, keys at rest and with W tapping in
   Lowest point mode (run it on a build without the log to compare; it then
   stops after this step)
41 Lowest point mode: a quick tap on W is logged as fired clean, early,
   with its fire depth, start-to-fire time, hold and step; its trace (0xB6)
   has 8 samples up to the fire and 24 after, 250 us apart, the fire sample
   is the fire depth
42 a shallow quick brush that fires is logged as a caught misclick; the
   second one also says the key went one step stricter; marking it (0xB1)
   adds a mark event and flags the brush event and its trace
43 a slow press fires at the firm point: clean, not early, no trace; small
   wobbles are logged only while they teach the key its rest
44 neighbour shadow: T and H dragged along by a hard G press are logged as
   held back by the shadow, G as fired
45 keys outside Lowest point mode: an Intent Trigger tap (early), a plain key
   press (not early), a brush that does not press, a re-press 5 ms after the
   let-go (rebound)
46 paging: 4 events per packet, the cursor goes on; a cursor older than the
   log says "lost" and starts at the oldest; clear; refusals; trace clear
"""
import struct
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_207_keys_emu.py").read_text()
exec(compile(_src[: _src.index("# 17.")], str(_here / "check_207_keys_emu.py"), "exec"))

EVENTS, SNAPSHOT, MISCLICK, SHADOW = 0xB4, 0xB6, 0xB1, 0xB2
G, H, T_KEY = 35, 36, 20
WHY = {1: "clean", 2: "meant", 3: "misclick", 4: "dropped", 5: "brush", 6: "rest", 7: "held back",
       8: "shadowed", 9: "mark"}


def idle(ms):
    for _ in range(int(ms * 4)):
        step({})


# 40. cost of the log: instructions per matrix_scan
def scan_cost(travel_fn, n):
    """Average instructions one matrix_scan runs, over n scans."""
    total = 0
    for i in range(n):
        T_US[0] += 250
        now[0] = T_US[0]
        tr = travel_fn(i)
        for k in range(N_KEYS):
            adc = REST + int(800 * tr.get(k, 0.0))
            b.uc.mem_write(S["adc_values"] + 2 * k, struct.pack("<H", 4095 - adc))
            b.uc.mem_write(S["key_matrix"] + k * KS, struct.pack("<H", adc))
            for gate in GATE:
                b.uc.mem_write(gate + 2 * k, struct.pack("<H", adc))
        b.shadow[0xE0001004] = (T_US[0] * (F_CPU // 1_000_000)) & 0xFFFFFFFF
        b.w32(S["uwTick"], T_US[0] // 1000)
        before = sum(b.hot.values())
        b.run(S["matrix_scan"], count=2_000_000, reset_sp=False)
        total += sum(b.hot.values()) - before
        b.run(S["layout_task"], count=600_000, reset_sp=False)
    return total / n


def w_taps(i):
    """W tapped: down to 0.8 in 10 ms, held 20 ms, up in 10 ms, 20 ms rest."""
    p = i % 240
    t = 0.8 * p / 40 if p < 40 else 0.8 if p < 120 else 0.8 * (1 - (p - 120) / 40) if p < 160 else 0.0
    return {W: t}


b.restore(snap_defaults)
for k in range(N_KEYS):
    b.uc.mem_write(S["key_matrix"] + k * KS, struct.pack("<HHH", REST, REST, BOTTOM))
idle(5)
rest_cost = scan_cost(lambda i: {}, 40)
assert command(LP_SET, 0, 1)[1] == 1
idle(5)
lp_rest_cost = scan_cost(lambda i: {}, 40)
lp_tap_cost = scan_cost(w_taps, 480)
has_log = "ev_ring" in S
print(f"40 instructions per matrix_scan ({'with' if has_log else 'WITHOUT'} the event log): "
      f"keys at rest (defaults) {rest_cost:.0f}, Lowest point at rest {lp_rest_cost:.0f}, "
      f"W tapping in Lowest point mode {lp_tap_cost:.0f}")
if not has_log:
    print("no event log in this build: only the cost was measured")
    raise SystemExit(0)


def decode(e):
    return dict(key=e[0], why=e[1] & 15, lp=bool(e[1] & 0x10), fast=bool(e[1] & 0x20),
                rebound=bool(e[1] & 0x40), marked=bool(e[1] & 0x80), chg=e[2] & 0x3F,
                trace=bool(e[2] & 0x40), peak=e[3], fire=e[4], speed=e[5], ttf=e[6], hold=e[7],
                step=e[8], tid=e[9], ms=e[10] | e[11] << 8)


cursor = [0]


def head():
    o = command(EVENTS, 0, 0xFF, 0xFF)
    return o[53] | o[54] << 8


def new_events():
    """The events logged since the last call."""
    got = []
    while True:
        o = command(EVENTS, 0, cursor[0] & 255, cursor[0] >> 8)
        assert o[4] == 0, "events lost"
        n = o[3]
        got += [decode(o[5 + 12 * i: 17 + 12 * i]) for i in range(n)]
        cursor[0] = o[1] | o[2] << 8
        if n < 4:
            return got


def all_events():
    """Every event the log still holds (a cursor far back)."""
    o = command(EVENTS, 0, (head() + 1) & 255, ((head() + 1) >> 8) & 255)
    assert o[4] == 1
    got = []
    cur = o[1] | o[2] << 8
    got += [decode(o[5 + 12 * i: 17 + 12 * i]) for i in range(o[3])]
    while o[3] == 4:
        o = command(EVENTS, 0, cur & 255, cur >> 8)
        cur = o[1] | o[2] << 8
        got += [decode(o[5 + 12 * i: 17 + 12 * i]) for i in range(o[3])]
    return got


def trace(tid):
    for slot in range(8):
        o = command(SNAPSHOT, 0, slot)
        assert o[1] == 8
        t = o[2:46]
        if t[4] and t[2] == tid:
            return dict(key=t[0], flags=t[1], id=t[2], pre=t[3], n=t[4], step=t[5], nb_key=t[6],
                        nb=t[7], period=t[8] | t[9] << 8, ms=t[10] | t[11] << 8, d=list(t[12:12 + t[4]]))
    return None


def learned(k):
    return list(b.uc.mem_read(S["soul_lp_learned"] + 3 * k, 3))


# 41. Lowest point mode, a quick full tap on W
b.restore(snap)
T_US[0] = 10_000_000
assert command(LP_SET, 0, 1)[1] == 1
idle(10)
cursor[0] = head()
step_w = learned(W)[0]
fired_at = ramp([W], 0.3, 10, hold_ms=40)        # about 28 units/ms (as check_208)
ramp([W], 0.0, 8, frm=0.3)
idle(20)
ev = new_events()
assert len(ev) == 1, ev
e = ev[0]
assert e["key"] == W and e["why"] == 1 and e["lp"] and e["fast"] and not e["rebound"] and e["chg"] == 0, e
assert e["fire"] == fired_at[W] and 0 < e["fire"] <= 32 and e["peak"] > 60 and e["step"] == step_w, (e, fired_at)
assert 5 <= e["ttf"] <= 60 and 10 <= e["hold"] <= 14 and e["speed"] >= 15 and e["trace"], e
tr = trace(e["tid"])
assert tr and tr["key"] == W and tr["flags"] & 3 == 3 and tr["pre"] == 8 and tr["n"] == 32 and tr["period"] == 250, tr
assert tr["d"][7] == e["fire"] and tr["d"][0] < tr["d"][7] < tr["d"][8] and tr["step"] == step_w, tr
print(f"41 Lowest point W tap: logged clean, early at travel {e['fire']} ({e['ttf'] / 10:.1f} ms after it "
      f"started), deepest {e['peak']}, {e['speed']} units/ms, held {e['hold'] * 4} ms, step {e['step']}; "
      f"trace #{tr['id']}: {tr['d'][:10]}... 250 us apart, fire = sample 8")


# 42. shallow quick brushes that fire: misclicks; then marked
def brush(k, depth, ms):
    n = int(ms * 4)
    hit = False
    for i in range(1, n + 1):
        step({k: depth * i / n})
        hit |= pressed(k)
    for i in range(1, n + 1):
        step({k: depth * (1 - i / n)})
        hit |= pressed(k)
    idle(30)
    return hit


for _ in range(5):                                   # its usual depth first
    ramp([W], 0.3, 10, hold_ms=40)
    ramp([W], 0.0, 8, frm=0.3)
    idle(20)
new_events()
assert brush(W, 0.035, 3), "the brush did not fire"
e1 = new_events()
assert len(e1) == 1 and e1[0]["why"] == 3 and e1[0]["fast"] and e1[0]["chg"] == 0 and e1[0]["peak"] < 38, e1
assert brush(W, 0.035, 3)
e2 = new_events()
assert len(e2) == 1 and e2[0]["why"] == 3 and e2[0]["chg"] == 1 and e2[0]["step"] == step_w + 1, e2
assert command(MISCLICK, 255)[1:4] == bytes([W, 1, step_w + 2])
e3 = new_events()
assert len(e3) == 1 and e3[0]["why"] == 9 and e3[0]["key"] == W and e3[0]["chg"] == 1 and e3[0]["step"] == step_w + 2, e3
log = all_events()
assert [x["marked"] for x in log if x["why"] == 3] == [False, True], log
assert trace(e2[0]["tid"])["flags"] & 4, "trace not marked"
print(f"42 brushes to travel {e1[0]['peak']}: both logged as caught misclicks, the second made W stricter "
      f"(step {step_w} -> {step_w + 1}); the misclick key: a mark event (step {step_w + 2}), the brush "
      f"event and its trace marked")

# 43. a slow press: fires at the firm point, not early; a wobble: nothing
fired_at = ramp([W], 0.5, 150, hold_ms=60)
ramp([W], 0.0, 10, frm=0.5)
idle(20)
e4 = new_events()
assert len(e4) == 1 and e4[0]["why"] == 1 and not e4[0]["fast"] and not e4[0]["trace"], e4
assert e4[0]["fire"] == fired_at[W] and e4[0]["fire"] >= 30 and e4[0]["ttf"] > 100, (e4, fired_at)
# small slow wobbles: logged while they teach the key its rest, then not
for _ in range(5):
    brush(W, 0.007, 10)
taught = new_events()
assert 1 <= len(taught) <= 4 and all(x["why"] == 5 and x["chg"] == 0x10 for x in taught), taught
for _ in range(3):
    brush(W, 0.007, 10)
assert new_events() == []
print(f"43 a slow press fired at the firm point {e4[0]['fire']}: clean, not early, no trace; "
      f"small wobbles: {len(taught)} logged as brushes that raised the rest, then nothing")


# 44. the neighbour shadow
def knock(followers, frac=0.12, ms=3, to=0.3):
    n = int(ms * 4)
    for i in range(1, n + 1):
        t = to * i / n
        step({G: t, **{k: t * frac for k in followers}})
    for _ in range(40):
        step({G: to, **{k: to * frac for k in followers}})
    for i in range(1, 33):
        t = to * (1 - i / 32)
        step({G: t, **{k: t * frac for k in followers}})
    idle(60)


knock([T_KEY, H])
e5 = {x["key"]: x for x in new_events()}
assert e5[G]["why"] == 1 and e5[G]["fire"], e5
assert e5[T_KEY]["why"] == 8 and e5[H]["why"] == 8 and not e5[T_KEY]["fire"], e5
print(f"44 G hard with T and H dragged along: G clean (at {e5[G]['fire']}), T and H logged as held "
      f"back by the neighbour shadow (deepest {e5[T_KEY]['peak']} / {e5[H]['peak']})")

# 45. keys outside Lowest point mode
assert command(LP_SET, 0, 0)[1] == 0
set_keys(0, A, [[F_INTENT | F_PRINT, 0, 0, 6, 8, 8]])
set_keys(0, D, [[F_PRINT, 0, 0, 6, 8, 8]])           # D plain (the defaults give it Ultra Click)
idle(10)
new_events()
f_a = ramp([A], 0.5, 4, hold_ms=30)
ramp([A], 0.0, 4, frm=0.5)
idle(10)
f_d = ramp([D], 0.6, 20, hold_ms=30)
ramp([D], 0.0, 4, frm=0.6)
step({}, 250)
for _ in range(20):                                  # pressed again 5 ms after the let-go
    step({})
f_d2 = ramp([D], 0.6, 20, hold_ms=10)
ramp([D], 0.0, 4, frm=0.6)
idle(100)
brush(S_KEY, 0.08, 10)
brush(S_KEY, 0.01, 10)
e6 = new_events()
got = [(x["key"], WHY[x["why"]], x["fast"], x["rebound"]) for x in e6]
assert got == [(A, "clean", True, False), (D, "clean", False, False), (D, "clean", False, True),
               (S_KEY, "brush", False, False)], got
assert e6[0]["fire"] == f_a[A] and e6[1]["fire"] == f_d[D] and e6[0]["step"] == 255 and not e6[0]["lp"], e6
assert 6 <= e6[0]["hold"] <= 9, e6[0]
print(f"45 outside Lowest point mode: A (Intent) tap early at {f_a[A]}, D (plain) at {f_d[D]}, D again "
      f"5 ms after its let-go -> rebound, S brushed to {e6[3]['peak']} -> brush, a 0.01 wobble -> nothing")

# 46. paging, lost events, clear, refusals
h = head()
assert len(all_events()) == h, (len(all_events()), h)  # fewer than 256 so far: all kept
b.uc.mem_write(S["ev_head"], struct.pack("<H", 1000))
b.uc.mem_write(S["ev_tail"], struct.pack("<H", 1000 - 256))
o = command(EVENTS, 0, 0, 0)
assert o[4] == 1 and o[3] == 4 and (o[1] | o[2] << 8) == 1000 - 256 + 4 and o[57] | o[58] << 8 == 256, list(o[:8])
o = command(EVENTS, 0, 0xE4, 0x03)                   # cursor 996: the last 4
assert o[4] == 0 and o[3] == 4 and (o[1] | o[2] << 8) == 1000
o = command(EVENTS, 1)
assert o[3] == 0 and (o[1] | o[2] << 8) == 1000 and o[53] | o[54] << 8 == 1000
o = command(EVENTS, 0, 0xE4, 0x03)
assert o[4] == 1 and o[3] == 0                       # cleared
cursor[0] = 1000
ramp([D], 0.6, 20, hold_ms=10)
ramp([D], 0.0, 4, frm=0.6)
idle(20)
assert [x["key"] for x in new_events()] == [D]
command(EVENTS, 2, expect=False)
command(SNAPSHOT, 0, 8, expect=False)
command(SNAPSHOT, 2, expect=False)
assert command(SNAPSHOT, 1)[1] == 8 and all(command(SNAPSHOT, 0, s)[6] == 0 for s in range(8))
print("46 4 events per packet; a cursor older than the log: 'lost', from the oldest kept; clear; "
      "bad operations and trace slot 8 refused; traces cleared")
print("all ok")

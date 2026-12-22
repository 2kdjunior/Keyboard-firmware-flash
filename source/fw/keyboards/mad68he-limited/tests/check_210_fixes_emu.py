"""Soul 68 HE 2.10 fixes (bug audit 2026-12-19 and the upstream scan) in
Unicorn, on the real build.

usage: python check_210_fixes_emu.py firmware.elf   (raw.bin next to it)

Runs check_207_matrix_emu.py's harness (its code up to test 1, which runs
check_soul_emu.py's up to test 3) and then:

1 chatter at the actuation point: W at actuation 64, a slow press, then the
  finger sits on the point for 0.5 s with the reading flickering by one ADC
  count. Plain Rapid Trigger 11/11 and Intent + Rapid Trigger (the MAD68
  default), not Continuous: one press (2.09: 999)
2 rest tracking: a finger hovering on W after a Rapid Trigger let-go (plain
  RT Continuous, and Intent + RT) for 3 s does not become W's rest (2.09:
  +10 counts); a key at rest that never pressed still follows its sensor
3 USB: W held through an unplug (umount) or a bus reset (the PC configures
  the keyboard again): the PC gets W again (2.09: never, until pressed again)
4 Mac mode toggled while Left Alt is held: letting go of Alt leaves no
  modifier down (2.09: Alt stayed in the report)
5 work by column: after a stall the scan starts its frame where it picks up,
  so the bump guard does not add up the fast keys of two part frames (2.09:
  tripped for 40 ms)
6 the ADC chain: an overrun and a DMA error start it again (counted); with no
  frame for 20 ms the main loop starts it again, and while it stays stopped
  every key is let go (2.09: W held stayed held for good); frames back, W
  pressed again
"""
import struct
from pathlib import Path

from unicorn.arm_const import UC_ARM_REG_R0, UC_ARM_REG_R2, UC_ARM_REG_R3  # noqa: E402

_here = Path(__file__).resolve().parent
_src = (_here / "check_207_matrix_emu.py").read_text()
exec(compile(_src[: _src.index("# 1. filter")], str(_here / "check_207_matrix_emu.py"), "exec"))

SET_OPTIONS, GET_OPTIONS, SET_KEYMAP = 10, 9, 129
KC_LALT = 0x7D
E = 18
FAILS = []


def check(cond, msg):
    if not cond:
        FAILS.append(msg)
        print("FAIL:", msg)


def in_report(kc):
    raw = bytes(b.uc.mem_read(S["kb_report"], 28))
    hid = kc + 2
    return bool(raw[8 + hid // 8] >> (hid & 7) & 1)


# 1. chatter at the actuation point (bug audit #1)
def chatter_fresh(rt, intent, cont=0):
    b.restore(fresh)
    T_US[0] = 10_000_000
    command(SET_ACT, 0, W, 1, 64, rt, rt, cont)
    set_keys(0, W, [[(F_INTENT if intent else 0) | F_PRINT, 0, 0, 6, 8, 8]])
    for k in range(N_KEYS):
        b.uc.mem_write(S["key_matrix"] + k * KS, struct.pack("<HHH", REST, REST, BOTTOM))
    for _ in range(20):
        step({})


def chatter(rt, intent, cont=0):
    chatter_fresh(rt, intent, cont)
    t = 0.0
    while not pressed(W):                      # slow: never "fast"
        t += 0.25 / 800
        step({W: t})
        assert t < 0.5, "never pressed"
    c = int(t * 800) + 2
    while True:
        step({W: c / 800})
        if distance(W) < 64:
            break
        c -= 1
    edge = c + 1                               # reads 64 here, 63 one count lower
    step({W: edge / 800})
    presses, was = 0, in_report(KC_W)
    for i in range(2000):                      # 0.5 s, 1-count flicker on the point
        step({W: (edge - (i % 2)) / 800})
        r = in_report(KC_W)
        presses += r and not was
        was = r
    held = pressed(W)
    # a real let-go still lets go
    for i in range(1, 41):
        step({W: edge / 800 * (1 - i / 40)})
    return presses, held, pressed(W)


res = {}
for name, rt, intent, cont in (("plain key", 0, False, 0), ("plain Rapid Trigger 11/11", 11, False, 0),
                               ("Intent + Rapid Trigger 11/11", 11, True, 0),
                               ("plain Rapid Trigger 11/11 Continuous", 11, False, 1)):
    n, held, after = chatter(rt, intent, cont)
    res[name] = n
    check(n == 0 and held and not after, f"1 chatter: {name}: {n} new presses, held {held}, let go {not after}")
print("1 chatter at the actuation point (1-count flicker for 0.5 s): new presses "
      + ", ".join(f"{k} {v}" for k, v in res.items()))


# 2. rest tracking does not absorb a hovering finger (upstream #6, Leiifa)
def counts_for(k, target):
    """Sensor counts over rest at which key k first reads distance `target`."""
    snap_c = b.snapshot()
    for off in range(1, 60):
        level[k] = LEVEL[k] + off
        frames(12)
        if ks(k)[3] >= target:
            break
    b.restore(snap_c)
    level[k] = LEVEL[k]
    return off


def rest_case(intent, target):
    b.restore(fresh)
    level[:] = LEVEL
    set_time(20_000_000)
    command(SET_ACT, 0, W, 1, 40, 11, 11, 1)
    set_keys(0, W, [[(F_INTENT if intent else 0) | F_PRINT, 0, 0, 6, 8, 8]])
    recalibrate()
    frames(50)
    hover, e_off = counts_for(W, target), counts_for(E, 6)
    rest0, rest_e0 = ks(W)[1], ks(E)[1]
    fired = move(W, LEVEL[W] + 500, 10, watch=(W,))
    frames(150)
    assert W in fired and ks(W)[4], "W not pressed"
    move(W, LEVEL[W] + hover, 15)
    move(E, LEVEL[E] + e_off, 200)              # E: sensor sits a little higher, never pressed
    assert not ks(W)[4], "W not let go"
    d = ks(W)[3]
    seen = set()
    for i in range(4600):                       # 3 s hovering (+-1 count)
        level[W] = LEVEL[W] + hover + (i % 3) - 1
        frame()
        seen.add(ks(W)[4])
    return ks(W)[1] - rest0, ks(E)[1] - rest_e0, d, seen


for name, intent, target in (("plain Rapid Trigger Continuous", False, 8),
                             ("Intent + Rapid Trigger Continuous", True, 8)):
    dw, de, d, seen = rest_case(intent, target)
    check(dw == 0 and seen == {0}, f"2 rest: {name}: W's rest moved {dw} counts under a finger hovering at "
          f"distance {d} (pressed states {seen})")
    check(de >= 2, f"2 rest: a key at rest a little high followed it by only {de}")
    print(f"2 rest tracking, {name}: a finger hovering at distance {d} for 3 s moved W's rest by {dw} counts; "
          f"an idle key a few counts high followed by {de}")

# 3 / 4. USB report harness (check_208_keys_emu.py test 38)
usb = {"ready": True, "mounted": 1, "suspended": 0}
sent = []
R0 = UC_ARM_REG_R0


def on_report(bd):
    if bd.reg(R0) == 0:
        if not usb["ready"] or not usb["mounted"]:
            bd.uc.reg_write(R0, 0)
            return
        raw = bytes(bd.uc.mem_read(bd.reg(UC_ARM_REG_R2), bd.reg(UC_ARM_REG_R3)))
        keys = {hid - 2 for hid in range(4, 160) if raw[8 + hid // 8] >> (hid & 7) & 1}
        keys |= {0x7B + m for m in range(8) if raw[0] >> m & 1}
        sent.append((T_US[0], keys))
        usb["ready"] = False
    bd.uc.reg_write(R0, 1)


def usb_setup():
    b.skip.discard(S["hid_send_reports"])
    for name, fn in (("tud_hid_n_ready",
                      lambda bd: bd.uc.reg_write(R0, int(usb["mounted"] and (usb["ready"] or bd.reg(R0) != 0)))),
                     ("tud_mounted", lambda bd: bd.uc.reg_write(R0, usb["mounted"])),
                     ("tud_suspended", lambda bd: bd.uc.reg_write(R0, usb["suspended"])),
                     ("tud_remote_wakeup", lambda bd: bd.uc.reg_write(R0, 1)),
                     ("tud_hid_n_report", on_report)):
        b.calls[S[name]] = fn
        b.skip.add(S[name])


def usb_teardown():
    b.skip.add(S["hid_send_reports"])
    for name in ("tud_hid_n_ready", "tud_mounted", "tud_suspended", "tud_remote_wakeup", "tud_hid_n_report"):
        b.calls.pop(S[name], None)
        b.skip.discard(S[name])


def poll():
    if not usb["ready"] and usb["mounted"]:
        usb["ready"] = True
        b.run(S["tud_hid_report_complete_cb"], count=200_000, args=(0, 0, 28), reset_sp=False)


def run_ms(travels, ms):
    for _ in range(int(ms * 4)):
        step(travels)
        b.run(S["hid_task"], count=200_000, reset_sp=False)
        if T_US[0] % 1000 == 0:
            poll()


def usb_fresh():
    b.restore(fresh)
    T_US[0] = 10_000_000
    usb.update(ready=True, mounted=1, suspended=0)
    set_keys(0, W, [[F_PRINT, 0, 0, 6, 8, 8]])
    command(SET_ACT, 0, W, 1, 40, 0, 0, 0)
    for k in range(N_KEYS):
        b.uc.mem_write(S["key_matrix"] + k * KS, struct.pack("<HHH", REST, REST, BOTTOM))
    run_ms({}, 10)
    sent.clear()


usb_setup()
for how in ("unplug", "bus reset"):
    usb_fresh()
    run_ms({W: 0.8}, 20)
    assert sent and KC_W in sent[-1][1], sent
    usb["mounted"] = 0                                   # the PC forgets every key
    if how == "unplug" and "tud_umount_cb" in S:
        b.run(S["tud_umount_cb"], count=200_000, reset_sp=False)
    run_ms({W: 0.8}, 20)
    usb.update(mounted=1, ready=True)
    if "tud_mount_cb" in S:                              # SET_CONFIGURATION: configured again
        b.run(S["tud_mount_cb"], count=200_000, reset_sp=False)
    sent.clear()
    run_ms({W: 0.8}, 30)
    got = any(KC_W in k for _, k in sent)
    check(got, f"3 USB {how}: W held through it never reached the PC again ({len(sent)} reports)")
    run_ms({}, 10)
    check(sent and KC_W not in sent[-1][1], f"3 USB {how}: W not let go afterwards")
    print(f"3 USB {how} with W held: {len(sent)} reports after the PC configured the keyboard again, "
          f"W in them: {got}")

# 4. Mac mode toggled while Left Alt is held
usb_fresh()
command(SET_KEYMAP, 0, 0, E, 1, KC_LALT)
set_keys(0, E, [[F_PRINT, 0, 0, 6, 8, 8]])
command(SET_ACT, 0, E, 1, 40, 0, 0, 0)
opts = struct.unpack("<H", command(GET_OPTIONS)[1:3])[0]
run_ms({E: 0.8}, 10)
check(KC_LALT in sent[-1][1], f"4 Mac mode: Left Alt not sent {sent[-1:]}")
command(SET_OPTIONS, *struct.pack("<H", opts | 0x40))       # Mac mode on, Alt held
run_ms({E: 0.8}, 5)
run_ms({}, 10)
mods = b.uc.mem_read(S["kb_report"], 1)[0]
check(mods == 0 and not sent[-1][1], f"4 Mac mode on while Alt held: modifiers left {mods:#04x} {sent[-1:]}")
run_ms({E: 0.8}, 10)
check(sent[-1][1] == {0x7E}, f"4 Mac mode: Left Alt key now sends GUI {sent[-1:]}")
command(SET_OPTIONS, *struct.pack("<H", opts))               # and off again, held
run_ms({E: 0.8}, 5)
run_ms({}, 10)
mods2 = b.uc.mem_read(S["kb_report"], 1)[0]
check(mods2 == 0 and not sent[-1][1], f"4 Mac mode off while held: modifiers left {mods2:#04x}")
print(f"4 Mac mode toggled with Left Alt held, then let go: modifiers left {mods:#04x} (on), "
      f"{mods2:#04x} (off)")
usb_teardown()

# 5. work by column: the frame starts where the scan picks up after a stall
BUF = 0x20018100
COLS = 15
SEQ, CYC, FRAMES = S["adc_column_seq"], S["adc_column_cycles"], S["adc_frame_count"]
col_keys = []
for c in range(COLS):
    b.run(S["analog_column_keys"], count=100_000, args=(c, BUF), reset_sp=False)
    col_keys.append(list(b.uc.mem_read(BUF, b.reg(UC_ARM_REG_R0))))
assert sorted(k for ck in col_keys for k in ck) == list(range(N_KEYS)), col_keys
COL_US = FRAME_US / COLS
cur = [0]
t_col = [0.0]


def isr_column():
    c = cur[0]
    t_col[0] += COL_US
    set_time(round(t_col[0]))
    for k in col_keys[c]:
        b.uc.mem_write(S["adc_values"] + 2 * k, struct.pack("<H", 4095 - level[k]))
    b.w32(SEQ + 4 * c, (b.r32(SEQ + 4 * c) + 1) & 0xFFFFFFFF)
    b.w32(CYC + 4 * c, (T_US[0] * (F_CPU // 1_000_000)) & 0xFFFFFFFF)
    if c == COLS - 1:
        b.w32(FRAMES, (b.r32(FRAMES) + 1) & 0xFFFFFFFF)
    cur[0] = (c + 1) % COLS
    return c


def scan_now():
    b.run(S["matrix_scan"], count=2_000_000, reset_sp=False)
    return b.reg(UC_ARM_REG_R0) & 0xFF


b.restore(fresh)
level[:] = LEVEL
set_time(20_000_000)
recalibrate()
t_col[0] = T_US[0]
matrix_scan_hook = b.calls.pop(S["matrix_scan"])
for _ in range(3 * COLS):
    isr_column()
    scan_now()
while cur[0] != 3:                          # columns 0-2 of a frame worked on
    isr_column()
    scan_now()
BUMP = S["soul_bump"]
trips0 = struct.unpack("<H", bytes(b.uc.mem_read(BUMP + 6, 2)))[0]
# The fast keys of columns 0-2 (5 = SOUL_BUMP_KEYS, too few alone to be a
# bump of the desk in a frame of their own)
b.uc.mem_write(BUMP + 4, bytes([5]))
for _ in range(COLS + 3):                   # the main loop held up: columns 3..14, 0..5 converted
    isr_column()
scan_now()
trips = struct.unpack("<H", bytes(b.uc.mem_read(BUMP + 6, 2)))[0] - trips0
check(trips == 0, f"5 by column: after a stall the bump guard added up two part frames and tripped ({trips})")
print(f"5 by column: after a stall the scan started its frame at column 6; bump guard trips: {trips}")
b.calls[S["matrix_scan"]] = matrix_scan_hook

# 6. the ADC conversion chain restarts itself; while stopped no key stays held
ADC1_SR, ADC1_CR1, TIM10_CR1, DMA2_LISR, DMA2_S0CR = 0x40012000, 0x40012004, 0x40014400, 0x40026400, 0x40026410
b.restore(fresh)
level[:] = LEVEL
set_time(20_000_000)
check("analog_faults" in S, "6 ADC: no fault counter (analog_fault_count)")


def faults():
    return b.r32(S["analog_faults"]) & 0xFFFF if "analog_faults" in S else 0


b.skip.discard(S["analog_init"])
b.uc.mem_write(S["adc_initialized"], b"\1")
b.run(S["analog_init"], count=5_000_000, reset_sp=False)
recalibrate()
# a column conversion starts (settle timer elapsed), then the ADC overruns
b.run(S["HAL_TIM_PeriodElapsedCallback"], count=200_000, args=(S["tim_handle"],), reset_sp=False)
assert b.shadow.get(DMA2_S0CR, 0) & 1, "DMA not started"
b.shadow[TIM10_CR1] = 0
b.shadow[ADC1_SR] = 1 << 5                                  # OVR
b.run(S["ADC_IRQHandler"], count=200_000, reset_sp=False)
f1 = faults()
check(f1 == 1 and b.shadow.get(TIM10_CR1, 0) & 1, f"6 ADC overrun: chain not started again "
      f"(faults {f1}, TIM10 CR1 {b.shadow.get(TIM10_CR1, 0):#x})")
# again, and a DMA transfer error this time
b.run(S["HAL_TIM_PeriodElapsedCallback"], count=200_000, args=(S["tim_handle"],), reset_sp=False)
b.shadow[ADC1_SR] = 0
b.shadow[TIM10_CR1] = 0
b.shadow[DMA2_LISR] = 1 << 3                                # TEIF0
b.run(S["DMA2_Stream0_IRQHandler"], count=500_000, reset_sp=False)
b.shadow[DMA2_LISR] = 0
f2 = faults()
check(f2 == 2 and b.shadow.get(TIM10_CR1, 0) & 1, f"6 ADC DMA error: chain not started again (faults {f2})")
b.run(S["HAL_TIM_PeriodElapsedCallback"], count=200_000, args=(S["tim_handle"],), reset_sp=False)
check(b.shadow.get(DMA2_S0CR, 0) & 1, "6 ADC: DMA not running after the restart")
print(f"6a ADC overrun and DMA error: the chain was started again each time (faults {f2})")

# W pressed (default Intent + Rapid Trigger), then the frames stop
events.clear()
move(W, LEVEL[W] + 500, 10)
frames(100)
b.run(S["layout_task"], count=600_000, reset_sp=False)
assert ks(W)[4] and in_report(KC_W), "W not pressed"
del b.calls[S["matrix_scan"]]               # no new frame per scan: the ADC has stopped
f0, released_ms, restart_ms = faults(), None, None
for i in range(1, 121):                     # 60 ms of main loop, every 0.5 ms
    set_time(T_US[0] + 500)
    write_adc()
    b.run(S["analog_task"], count=200_000, reset_sp=False)
    b.run(S["matrix_scan"], count=2_000_000, reset_sp=False)
    b.run(S["layout_task"], count=600_000, reset_sp=False)
    if restart_ms is None and faults() > f0:
        restart_ms = i / 2
    if released_ms is None and not ks(W)[4]:
        released_ms = i / 2
check(restart_ms is not None and 15 <= restart_ms <= 25, f"6 ADC stall: restarted at {restart_ms} ms")
check(released_ms is not None and released_ms <= 50 and not in_report(KC_W),
      f"6 ADC stall: W held for good with no frames (let go at {released_ms} ms)")
b.calls[S["matrix_scan"]] = matrix_scan_hook   # frames back (the main loop: analog_task, then the scan)
for _ in range(20):
    b.run(S["analog_task"], count=200_000, reset_sp=False)
    frame()
    b.run(S["layout_task"], count=600_000, reset_sp=False)
check(ks(W)[4] and in_report(KC_W), "6 ADC: W still down not pressed again once frames came back")
print(f"6b ADC stopped with W held: started again at {restart_ms} ms, every key let go at "
      f"{released_ms} ms; frames back: W pressed again {ks(W)[4] == 1}; fault count {faults()}")

if FAILS:
    print(f"FAILED: {len(FAILS)}")
    raise SystemExit(1)
print("all ok")

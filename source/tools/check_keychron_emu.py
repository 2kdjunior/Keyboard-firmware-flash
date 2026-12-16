#!/usr/bin/env python3
# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.

"""Run a Keychron / Lemokey HE build in Unicorn and check the scan wiring.

    python3 tools/check_keychron_emu.py build/keychron-q1he-ansi/firmware.elf [...]

Uses the MAD60 HE chip model (fw/keyboards/mad60he/tests/hmk_emu.py) with the
image at 0x08000000. No interrupts run: the boot stops where analog_init waits
for the first frames, then the test drives the ADC "conversion complete"
callback by hand, column after column, with a 74HC164 modelled from the GPIO
writes. Checks, against the target's keyboard.json:

  1. clocks: 16 MHz HSE -> PLL M 8 N 144 P 4 Q 6 (72 MHz, USB 48 MHz), 2 wait
     states; the TIM10 settle delay is 40 us at 72 MHz
  2. pins: sensor power on, radio module reset low, LED driver shutdown low,
     EEPROM write protect pulled up; shift register lines outputs
  3. ADC: APB2 / 8, 56-cycle samples on every row pin, one conversion per row
     in row order, AN4073 ADC1DC2 on
  4. scan: column c is read with only 74HC164 output c + start_index high
     (MR clears the chain on column 0), every reading lands on the key the
     keyboard.json matrix names, the knob switch reads 1900 down / 3000 up,
     the first 5 frames are dropped, frames are counted
  5. the Mac/Win switch picks layer 0 or 2
  6. sleep: with the RAM flag set, no USB power and the switch on Bluetooth,
     the boot turns the sensors off, arms EXTI on USB sense and the mode
     switch, enters stop mode and resets afterwards
"""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "fw" / "keyboards" / "mad60he" / "tests"))
import hmk_emu  # noqa: E402

hmk_emu.BASE = 0x08000000  # Keychron builds start at the bottom of flash

GPIO = {p: 0x40020000 + 0x400 * i for i, p in enumerate("ABCDE")}
RCC_PLLCFGR, FLASH_ACR = 0x40023804, 0x40023C00
ADC1, ADC_CCR = 0x40012000, 0x40012304
SYSCFG_PMC = 0x40013804
TIM10_ARR = 0x40014400 + 0x2C


def pin(name: str) -> tuple[int, int]:
    return GPIO[name[0]], int(name[1:])


class Chain:
    """74HC164s in a chain: DS shifts in on a CP rising edge, MR low clears."""

    def __init__(self, ds, cp, mr):
        self.ds, self.cp, self.mr = ds, cp, mr
        self.q: list[int] = [0] * 32
        self.level = {}

    def feed(self, log):
        for a, v in log:
            if a & 0x3FF != 0x18:  # BSRR only
                continue
            port = a & ~0x3FF
            for p, n in (self.ds, self.cp, self.mr):
                if p != port:
                    continue
                if v & (1 << n):
                    self._set((p, n), 1)
                if v & (1 << (n + 16)):
                    self._set((p, n), 0)

    def _set(self, line, val):
        old = self.level.get(line, 0)
        self.level[line] = val
        if line == self.mr and val == 0:
            self.q = [0] * 32
        if line == self.cp and old == 0 and val == 1 and self.level.get(self.mr, 0):
            self.q = [self.level.get(self.ds, 0)] + self.q[:-1]

    def high(self):
        return [i for i, b in enumerate(self.q) if b]


def check(elf: Path) -> None:
    kb = elf.parent.name
    kj = json.loads((ROOT / "fw" / "keyboards" / kb / "keyboard.json").read_text())
    an = kj["analog"]
    rows, matrix, sr = an["mux"]["input"], an["mux"]["matrix"], an["mux"]["shift_register"]
    digital = (an.get("digital") or {}).get("keys", [])
    cfg = (ROOT / "fw" / "keyboards" / kb / "config.h").read_text()
    raw = elf.parent / "raw.bin"
    if not raw.exists():
        shutil.copy(elf.parent / "firmware.bin", raw)
    ok = []

    # The OS switch pin reads low (Windows on most boards) unless set
    b = hmk_emu.Board(elf)
    syms = b.syms
    b.run(None, 3_000_000)
    sh, log = b.shadow, b.log

    # 1. clocks
    pll = sh[RCC_PLLCFGR]
    m, n, p, src, q = pll & 0x3F, (pll >> 6) & 0x1FF, ((pll >> 16) & 3) * 2 + 2, (pll >> 22) & 1, (pll >> 24) & 0xF
    assert (m, n, p, src, q) == (8, 144, 4, 1, 6), f"PLL M{m} N{n} P{p} src{src} Q{q}"
    assert 16 / m * n / p == 72 and 16 / m * n / q == 48
    assert sh[FLASH_ACR] & 0xF == 2, "flash wait states"
    assert sh[TIM10_ARR] == 72 * 40 - 1, f"TIM10 ARR {sh[TIM10_ARR]}"
    ok.append("clock 72 MHz / USB 48 MHz, 40 us settle")

    # 2. pins
    def odr(name):
        port, nn = pin(name)
        return (sh.get(port + 0x14, 0) >> nn) & 1

    def mode(name):
        port, nn = pin(name)
        return (sh.get(port, 0) >> (2 * nn)) & 3

    def pupd(name):
        port, nn = pin(name)
        return (sh.get(port + 0x0C, 0) >> (2 * nn)) & 3

    def define(name):
        import re
        m_ = re.search(rf"#define KEYCHRON_{name}_PORT GPIO(\w)\n#define KEYCHRON_{name}_PIN GPIO_PIN_(\d+)", cfg)
        return f"{m_.group(1)}{m_.group(2)}" if m_ else None

    power = define("SENSOR_POWER")
    if power:
        assert mode(power) == 1 and odr(power) == 1, f"sensor power {power}"
    radio = define("RADIO_RESET")
    assert mode(radio) == 1 and odr(radio) == 0, "radio reset"
    sdb = define("LED_SDB")
    assert mode(sdb) == 1 and odr(sdb) == 0, "LED shutdown"
    wp = define("EEPROM_WP")
    assert mode(wp) == 0 and pupd(wp) == 1, "EEPROM WP pull-up"
    for name in (sr["ds"], sr["cp"], sr["mr"]):
        assert mode(name) == 1, f"shift register {name} not an output"
    ok.append(f"pins: sensors {power} on, radio {radio} low, LEDs {sdb} off, EEPROM WP {wp} up")

    # 3. ADC
    assert (sh[ADC_CCR] >> 16) & 3 == 3, "ADC prescaler not /8"
    adc_pins = hmk_emu_pins = ["A0", "A1", "A2", "A3", "A4", "A5", "A6", "A7", "B0", "B1",
                               "C0", "C1", "C2", "C3", "C4", "C5"]
    chans = [adc_pins.index(r) for r in rows]
    smpr1, smpr2 = sh.get(ADC1 + 0x0C, 0), sh.get(ADC1 + 0x10, 0)
    for ch in chans:
        bits = (smpr1 >> (3 * (ch - 10))) & 7 if ch >= 10 else (smpr2 >> (3 * ch)) & 7
        assert bits == 3, f"channel {ch} sample time {bits}"
        assert mode(rows[chans.index(ch)]) == 3, f"row {rows[chans.index(ch)]} not analog"
    sqr = [sh.get(ADC1 + 0x34, 0), sh.get(ADC1 + 0x30, 0), sh.get(ADC1 + 0x2C, 0)]
    seq = [(sqr[i // 6] >> (5 * (i % 6))) & 0x1F for i in range(len(rows))]
    assert seq == chans, f"sequence {seq} != {chans}"
    assert (sh.get(ADC1 + 0x2C, 0) >> 20) & 0xF == len(rows) - 1, "sequence length"
    assert sh.get(SYSCFG_PMC, 0) & (1 << 16), "ADC1DC2"
    ok.append(f"ADC /8, 56 cycles, sequence {rows}, ADC1DC2")

    # 4. scan
    chain = Chain(pin(sr["ds"]), pin(sr["cp"]), pin(sr["mr"]))
    chain.feed(log)
    start = sr["start_index"]
    assert chain.high() == [start], f"after init: outputs {chain.high()} high, want [{start}]"
    cols = sr["columns"]
    cb, hadc = syms["HAL_ADC_ConvCpltCallback"], syms["adc_handle"]
    buf, values = syms["adc_buffer"], syms["adc_values"]
    frames = syms["adc_frame_count"]
    port_dk = None
    if digital:
        port_dk, n_dk = pin(digital[0]["pin"])
    nkeys = kj["keyboard"]["num_keys"]
    for frame in range(7):
        for c in range(cols):
            assert chain.high() == [c + start], f"frame {frame} column {c}: outputs {chain.high()}"
            for r in range(len(rows)):
                b.uc.mem_write(buf + 2 * r, (1000 + 16 * r + c + frame).to_bytes(2, "little"))
            if port_dk is not None:
                # knob switch down on even frames (active low)
                idr = sh.get(port_dk + 0x10, 0)
                sh[port_dk + 0x10] = idr & ~(1 << n_dk) if frame % 2 == 0 else idr | (1 << n_dk)
            b.log.clear()
            b.run(cb, 200_000, (hadc,))
            chain.feed(b.log)
            for r in range(len(rows)):
                k = matrix[r][c]
                if k:
                    got = int.from_bytes(b.uc.mem_read(values + 2 * (k - 1), 2), "little")
                    assert got == 1000 + 16 * r + c + frame, f"key {k - 1} (row {r} col {c}) = {got}"
        if digital:
            got = int.from_bytes(b.uc.mem_read(values + 2 * digital[0]["key"], 2), "little")
            assert got == (1900 if frame % 2 == 0 else 3000), f"knob switch {got}"
        init = b.uc.mem_read(syms["adc_initialized"], 1)[0]
        assert init == (1 if frame >= 5 else 0), f"frame {frame}: initialized {init}"
    assert b.r32(frames) == 7, f"frames counted {b.r32(frames)}"
    every = sorted(v for row in matrix for v in row if v) + [d["key"] + 1 for d in digital]
    assert sorted(every) == list(range(1, nkeys + 1)), "matrix does not cover every key once"
    ok.append(f"scan: {cols} columns via 74HC164 (start {start}), {nkeys} keys "
              f"({len(digital)} knob switch), 5 frames dropped")

    # 5. Mac/Win switch
    osw = define("OS_SWITCH")
    if osw:
        import re
        win = int(re.search(r"KEYCHRON_OS_SWITCH_WIN_LEVEL (\d)", cfg).group(1))
        port, nn = pin(osw)
        from unicorn.arm_const import UC_ARM_REG_R0
        got = []
        for level in (0, 1):
            sh[port + 0x10] = (sh.get(port + 0x10, 0) & ~(1 << nn)) | (level << nn)
            b.run(syms["keychron_default_layer"], 10_000)
            got.append(b.reg(UC_ARM_REG_R0))
        assert got == ([0, 2] if win == 0 else [2, 0]), f"OS switch layers {got}"
        ok.append(f"Mac/Win switch {osw}: Windows (level {win}) -> layer 0, Mac -> 2")

    # 6. sleep on battery
    sense = define("USB_SENSE")
    if sense:
        flag = syms["_board_bootloader_flag"] + 4
        sp, snum = pin(sense)
        bt = define("BT_SWITCH")
        regs = {sp + 0x10: 1 << snum}  # no USB power (sense level 0 = present)
        s = hmk_emu.Board(elf, regs)
        s.w32(flag, 0x534C4550)
        s.run(None, 300_000)
        # Unicorn stops on WFI: that is the stop mode. Wake it (as an EXTI
        # edge would) and let it go on.
        from unicorn.arm_const import UC_ARM_REG_PC
        pc = s.reg(UC_ARM_REG_PC)
        assert bytes(s.uc.mem_read(pc - 2, 2)) == b"\x30\xbf", f"not stopped on WFI ({pc:#x})"
        assert not any(a == 0xE000ED0C for a, v in s.log), "reset before sleeping"
        try:
            s.uc.emu_start(pc | 1, 0xFFFFFFFF, count=10_000)
        except Exception:  # noqa: BLE001 (the reset write ends it)
            pass
        sl = s.log
        reset = next((i for i, (a, v) in enumerate(sl) if a == 0xE000ED0C and v & 0xFFFF0004 == 0x05FA0004), None)
        assert reset is not None, "no reset after the sleep"
        scr = [v for a, v in sl[:reset] if a == 0xE000ED10]
        assert any(v & 4 for v in scr), "SLEEPDEEP never set (no stop mode)"
        assert any(a == 0x40007000 for a, v in sl[:reset]), "PWR_CR not written"
        imr = s.shadow.get(0x40013C00, 0)
        lines = {snum, pin(bt)[1]} | ({pin(define("P24G_SWITCH"))[1]} if define("P24G_SWITCH") else set())
        assert all(imr & (1 << ln) for ln in lines), f"EXTI IMR {imr:#x}, want lines {lines}"
        if power:
            pp, pn = pin(power)
            assert not (s.shadow.get(pp + 0x14, 0) >> pn) & 1, "sensors still powered in sleep"
        assert not any(a == 0x40003000 and v == 0xCCCC for a, v in sl), "watchdog started before sleeping"
        assert s.r32(flag) == 0, "sleep flag not cleared"
        # With USB power the same boot does not stop
        s2 = hmk_emu.Board(elf, {sp + 0x10: 0})
        s2.w32(flag, 0x534C4550)
        s2.run(None, 300_000)
        scr2 = [v for a, v in s2.log if a == 0xE000ED10 and v & 4]
        assert not scr2, "stopped with USB power present"
        ok.append(f"sleep: sensors off, EXTI on {sense}/{bt}, stop mode, reset after; not with USB power")

    print(f"{kb}:")
    for line in ok:
        print(f"  ok  {line}")


def main() -> None:
    for e in sys.argv[1:]:
        check(Path(e))
    print("all ok")


if __name__ == "__main__":
    main()

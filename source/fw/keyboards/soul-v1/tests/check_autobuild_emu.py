#!/usr/bin/env python3
"""Soul V1 auto-build on a model of the chip (Unicorn, same harness as the
MAD68 HE Limited checks). Run app/tests/autobuild_prep.mjs first.

usage: python check_autobuild_emu.py CASES_DIR

- an unfilled, damaged, or wrong-size board block -> straight to the MadLions
  updater (flag + reset), no pin driven, nothing written to flash
- a filled block (105C, and the made-up 66-key board with reversed columns and
  swapped rows): the pins the block names are driven, the ADC reads the rows in
  the block's order, every ADC reading lands on the right key, INFO says
  "board block build", 0xCE hands the block back byte for byte
"""
import json
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "mad60he" / "tests"))
from hmk_emu import Board  # noqa: E402

CASES = Path(sys.argv[1])
spec = json.loads((CASES / "cases.json").read_text())
FLAG, BOOT_MAGIC = 0x2001FFFC, 0x96969696
AIRCR_RESET = lambda a, v: a == 0xE000ED0C and v & 0xFFFF0004 == 0x05FA0004
GPIO = lambda port: 0x40020000 + 0x400 * port


def cold(case):
    b = Board(Path(spec["cases"][case]["dir"]) / "firmware.elf")
    b.run(None, 3_000_000)
    return b


for case in ("blank", "damaged", "wrong-count"):
    b = cold(case)
    assert b.r32(FLAG) == BOOT_MAGIC and any(AIRCR_RESET(a, v) for a, v in b.log), f"{case}: not sent to the updater"
    assert not b.flash_writes, f"{case}: wrote flash"
    outs = [(p, n) for p in range(4) for n in range(16)
            if (b.shadow.get(GPIO(p), 0) >> 2 * n) & 3 == 1]
    assert not outs, f"{case}: drove pins {outs}"
print("1 unfilled / damaged / wrong key count: straight to the MadLions updater, no pin driven, no flash written")

for case in ("auto-105c", "auto-1057"):
    c = spec["cases"][case]
    b = cold(case)
    S = b.syms
    assert b.r32(FLAG) != BOOT_MAGIC and not any(AIRCR_RESET(a, v) for a, v in b.log), f"{case}: reset"
    sh = b.shadow
    mode = lambda p, n: (sh.get(GPIO(p), 0) >> 2 * n) & 3
    odr = lambda p, n: (sh.get(GPIO(p) + 0x14, 0) >> n) & 1
    assert all(mode(p, n) == 1 for p, n in c["cols"]), f"{case}: columns not outputs"
    levels = [odr(p, n) for p, n in c["cols"]]
    assert levels == [0] + [1] * (len(c["cols"]) - 1), f"{case}: column levels {levels}"
    assert all(mode(p, n) == 3 for p, n, _ in c["rows"]), f"{case}: rows not analog"
    # every other GPIO A-D pin that is an output must be the LED line (PC9 is AF) - none
    outs = {(p, n) for p in range(4) for n in range(16) if mode(p, n) == 1}
    assert outs == {tuple(x) for x in c["cols"]}, f"{case}: other outputs {outs - {tuple(x) for x in c['cols']}}"
    sqr3 = sh.get(0x40012034, 0)
    seq = [(sqr3 >> (5 * i)) & 31 for i in range(5)]
    assert seq == [ch for _, _, ch in c["rows"]], f"{case}: ADC order {seq}"
    # each column: the ADC values land on the block's keys
    # the column being converted: a function static before 2.10, a file static since
    mux = S["current_mux_channel"] if "current_mux_channel" in S else S["current_mux_channel.0"]
    adc_buf, adc_vals = S["adc_buffer"], S["adc_values"]
    want = {}
    for col in range(len(c["cols"])):
        b.uc.mem_write(adc_vals, bytes(2 * c["numKeys"]))
        b.uc.mem_write(mux, bytes([col]))
        b.uc.mem_write(adc_buf, b"".join(struct.pack("<H", 1000 + col * 10 + (i % 5)) for i in range(16)))
        b.run(S["HAL_ADC_ConvCpltCallback"], 20_000, (S["adc_handle"],))
        got = struct.unpack_from(f"<{c['numKeys']}H", b.uc.mem_read(adc_vals, 2 * c["numKeys"]))
        exp = {k: 1000 + col * 10 + r for cc, r, k in c["matrix"] if cc == col}
        for k in range(c["numKeys"]):
            assert got[k] == exp.get(k, 0), f"{case}: column {col} key {k} read {got[k]}, want {exp.get(k, 0)}"
        want.update(exp)
    assert sorted(want) == list(range(c["numKeys"])), f"{case}: keys never read"
    # INFO byte 20 and the 0xCE block read-back
    IN, OUT, H = 0x20018000, 0x20018100, 0x20018200
    def cmd(*payload):
        b.uc.mem_write(IN, bytes(payload).ljust(64, b"\0"))
        b.uc.mem_write(OUT, bytes(64))
        b.run(S["soul_command"], 200_000, (IN, OUT, H))
        return bytes(b.uc.mem_read(OUT, 64))
    info = cmd(0xC0)
    assert info[1:5] == b"SOUL" and info[6] == c["numKeys"] and info[20] == 1, f"{case}: INFO {info[:21].hex()}"
    got = b""
    while len(got) < spec["blockSize"]:
        out = cmd(0xCE, len(got) & 255, len(got) >> 8)
        assert struct.unpack_from("<H", out, 1)[0] == spec["blockSize"] and out[3] > 0
        got += out[4:4 + out[3]]
    assert got == bytes(c["block"]), f"{case}: 0xCE block differs"
    # the default keymap the firmware loaded is the block's
    print(f"2 {case}: {c['numKeys']} keys, columns {' '.join('P' + 'ABCD'[p] + str(n) for p, n in c['cols'])} "
          f"(first active), rows ADC {seq}, every key read from its own column/row, INFO + 0xCE block read-back ok")
print("all ok")

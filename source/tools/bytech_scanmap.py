#!/usr/bin/env python3
"""Read the Hall sensor wiring of a Bytech "BY" board from its stock firmware.

Research tool (docs/BYTECH.md, "How the keys are wired"). It only reads the
file: nothing is run, nothing is written, no device is touched.

What it looks for (all found in the public HERO 68 HE 0x0320 excerpt):

  column chain   one GPIO port's ODR is changed with read-modify-write masks
                 0x4000 (data), 0x2000 (shift clock) and 0x8000 (latch): a
                 74HC595-style chain on pins 14 / 13 / 15 of that port
                 (GPIOC on the HERO 68 HE: PC14 / PC13 / PC15)
  sensor lines   ADC SQR2 / SQR3 words that hold one channel 4 times, then a
                 second channel 4 times (the stock firmware throws the first
                 sample of each channel away and adds the other three); each
                 channel is one sensor line (ch0-7 = PA0-PA7, ch8 = PB0,
                 ch9 = PB1, ch10-15 = PC0-PC5)
  key table      the 108-entry table that turns a key's logical position
                 (Esc = 1, '1' = 15, Tab = 28, ...) into a scan slot: found
                 through its lookup loop (ldr rM, =table ... cmp r0, #108).
                 Slot i is column i / 6 and line i % 6 of the scan.

The key table sits near the end of the app (0x08029B9E in HERO 68 HE 0x0320).
The public excerpt stops 18 bytes into it, so only the full stock file (the
owner's own firmware.bin) gives the whole table. Which sensor line each of the
6 slots of a column reads is NOT settled by this tool: the stock firmware
remaps it again at run time (a RAM table), which a static read cannot follow.
So the output is evidence for a person, never a pin map to build with.

  bytech_scanmap.py FILE [--base 0x08008000] [--json]

FILE is a BY update file (starts with "KB", file offset 0 = 0x08008000), a
raw app image (vector table at offset 0, base 0x08010000), or OpenAula's
rgbFirmware JSON (fields "rom" base64 and "romBase").

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU General Public License as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later
version. See <https://www.gnu.org/licenses/>.
"""
from __future__ import annotations

import argparse
import base64
import json
import struct
import sys
from pathlib import Path

GPIO_BASES = {0x40020000 + 0x400 * i: "GPIO" + "ABCDEFGHI"[i] for i in range(9)}
ADC_PINS = {**{c: f"PA{c}" for c in range(8)}, 8: "PB0", 9: "PB1",
            **{10 + i: f"PC{i}" for i in range(6)}}
KEY_TABLE_LEN = 108
# Bytech logical key positions (AnalogSense "bytech" codes; OpenAula hero68.board.ts)
POS_NAMES = {
    1: "Esc", 2: "F1", 3: "F2", 4: "F3", 5: "F4", 6: "F5", 7: "F6", 8: "F7", 9: "F8",
    10: "F9", 11: "F10", 12: "F11", 13: "F12", 14: "`", 15: "1", 16: "2", 17: "3",
    18: "4", 19: "5", 20: "6", 21: "7", 22: "8", 23: "9", 24: "0", 25: "-", 26: "=",
    27: "Backspace", 28: "Tab", 29: "Q", 30: "W", 31: "E", 32: "R", 33: "T", 34: "Y",
    35: "U", 36: "I", 37: "O", 38: "P", 39: "[", 40: "]", 41: "\\", 42: "CapsLock",
    43: "A", 44: "S", 45: "D", 46: "F", 47: "G", 48: "H", 49: "J", 50: "K", 51: "L",
    52: ";", 53: "'", 54: "Enter", 55: "LShift", 56: "Z", 57: "X", 58: "C", 59: "V",
    60: "B", 61: "N", 62: "M", 63: ",", 64: ".", 65: "/", 66: "RShift", 67: "LCtrl",
    68: "LWin", 69: "LAlt", 70: "Space", 71: "RAlt", 72: "Fn", 73: "RCtrl", 74: "Up",
    75: "Down", 76: "Left", 77: "Right", 98: "Insert", 99: "Delete", 102: "PageUp",
    103: "PageDown",
}


def load(path: Path, base: int | None):
    """(bytes, base address of byte 0)."""
    raw = path.read_bytes()
    if raw[:1] == b"{":
        d = json.loads(raw)
        return base64.b64decode(d["rom"]), int(d.get("romBase", 0x08010000))
    if base is not None:
        return raw, base
    if raw[:2] == b"KB":
        return raw, 0x08008000
    sp, reset = struct.unpack_from("<II", raw, 0)
    if 0x20000000 <= sp <= 0x20030000 and 0x08010000 <= reset < 0x08100000:
        return raw, 0x08010000
    raise ValueError("not a BY update file or app image (give --base)")


def thumb_expand_imm(i: int, imm3: int, imm8: int) -> int:
    v = (i << 11) | (imm3 << 8) | imm8
    if v >> 10 == 0:
        k = (v >> 8) & 3
        return [imm8, imm8 * 0x00010001, imm8 * 0x01000100, imm8 * 0x01010101][k]
    unrot = 0x80 | (v & 0x7F)
    rot = v >> 7
    return ((unrot >> rot) | (unrot << (32 - rot))) & 0xFFFFFFFF


def orr_bic_masks(code: bytes):
    """Count ORR/BIC (immediate, 32-bit Thumb) by mask value."""
    out = {"orr": {}, "bic": {}}
    for off in range(0, len(code) - 3, 2):
        h1, h2 = struct.unpack_from("<HH", code, off)
        if (h1 & 0xFBE0) not in (0xF040, 0xF020) or (h2 & 0x8000):
            continue
        op = "orr" if (h1 & 0xFBE0) == 0xF040 else "bic"
        m = thumb_expand_imm((h1 >> 10) & 1, (h2 >> 12) & 7, h2 & 0xFF)
        out[op][m] = out[op].get(m, 0) + 1
    return out


def words(code: bytes):
    for off in range(0, len(code) - 3, 4):
        yield off, struct.unpack_from("<I", code, off)[0]


def column_chain(code: bytes):
    """The 595-style chain: masks used on one port, and which port it is."""
    masks = orr_bic_masks(code)
    data = masks["orr"].get(0x4000, 0) and masks["bic"].get(0x4000, 0)
    clock = masks["orr"].get(0x2000, 0) and (masks["bic"].get(0x2000, 0) or masks["bic"].get(0xA000, 0))
    latch = masks["orr"].get(0x8000, 0) and masks["bic"].get(0xA000, 0)
    ws = [w for _, w in words(code)]
    # the scan settings block keeps the ADC1 base and the chain's port side by side
    ports = sorted({GPIO_BASES[b] for a, b in zip(ws, ws[1:]) if a == 0x40012000 and b in GPIO_BASES})
    if len(ports) != 1:
        ports = sorted({GPIO_BASES[w & ~0x3FF] for w in ws
                        if (w & ~0x3FF) in GPIO_BASES and (w & 0x3FF) == 0x14})
    if not (data and clock):
        return None
    port = ports[0][-1] if len(ports) == 1 else "?"
    return {
        "port": ports[0] if len(ports) == 1 else None,
        "data": f"P{port}14", "clock": f"P{port}13", "latch": f"P{port}15" if latch else None,
        "evidence": {"orr": {hex(k): v for k, v in masks["orr"].items() if k in (0x2000, 0x4000, 0x8000)},
                     "bic": {hex(k): v for k, v in masks["bic"].items() if k in (0x2000, 0x4000, 0xA000)},
                     "odr_literals": ports},
    }


def sqr_fields(v: int, n=6):
    return [(v >> (5 * i)) & 31 for i in range(n)]


def sensor_lines(code: bytes):
    """Channel pairs from SQR3 words laid out [a, a, a, a, b, b] (a != b)."""
    pairs, single = [], []
    for _, w in words(code):
        if w >> 30:
            continue
        f = sqr_fields(w)
        a, b = f[0], f[4]
        if a != b and a < 16 and b < 16 and f[:4] == [a] * 4 and f[4:] == [b, b]:
            if (a, b) not in pairs:
                pairs.append((a, b))
    # one channel in every rank (the third ADC); channel 0 reads as an all-zero word, so it can't be seen
    for _, w in words(code):
        f = sqr_fields(w)
        if not w >> 30 and 0 < f[0] < 16 and f == [f[0]] * 6 and not any(f[0] in p for p in pairs):
            if f[0] not in single:
                single.append(f[0])
    chans = sorted({c for p in pairs for c in p} | set(single))
    return {"pairs": pairs, "single": single, "channels": chans, "pins": [ADC_PINS[c] for c in chans]}


def key_table(code: bytes, base: int):
    """Find `ldr rM, [pc, #x]` ... `cmp r0, #108`, the table the literal names."""
    found = []
    for off in range(0, len(code) - 1, 2):
        h = struct.unpack_from("<H", code, off)[0]
        if h & 0xF8FF != 0x2800 | KEY_TABLE_LEN:          # cmp rN, #108
            continue
        for back in range(2, 26, 2):
            p = off - back
            if p < 0:
                break
            g = struct.unpack_from("<H", code, p)[0]
            if g & 0xF800 != 0x4800:                       # ldr rM, [pc, #imm8*4]
                continue
            lit = ((base + p + 4) & ~3) + (g & 0xFF) * 4
            if not base <= lit < base + len(code) - 3:
                continue
            addr = struct.unpack_from("<I", code, lit - base)[0]
            if base <= addr < base + len(code) + 0x40000:
                found.append((base + off, addr))
            break
    if not found:
        return None
    at, addr = found[0]
    start = addr - base
    n = max(0, min(KEY_TABLE_LEN, (len(code) - start) // 2))
    ents = list(struct.unpack_from(f"<{n}H", code, start)) if n else []
    slots = []
    for i, pos in enumerate(ents):
        if pos in (0, 0xFFFF):
            continue
        slots.append({"slot": i, "column": i // 6, "line": i % 6, "pos": pos,
                      "key": POS_NAMES.get(pos, str(pos))})
    return {"lookup_at": hex(at), "table_at": hex(addr), "entries_read": n,
            "complete": n == KEY_TABLE_LEN, "slots": slots}


def scan(code: bytes, base: int):
    return {"base": hex(base), "size": len(code), "column_chain": column_chain(code),
            "sensor_lines": sensor_lines(code), "key_table": key_table(code, base)}


def text(r) -> str:
    out = [f"image: {r['size']} bytes at {r['base']}"]
    c = r["column_chain"]
    if c:
        out.append(f"column chain: data {c['data']}, shift clock {c['clock']}, latch {c['latch'] or 'none found'}"
                   f" (port {c['port'] or 'not settled'})")
    else:
        out.append("column chain: not found")
    s = r["sensor_lines"]
    if s["pairs"]:
        out.append("sensor line pairs (ADC channel, read 4 times each): "
                   + ", ".join(f"ch{a}+ch{b}" for a, b in s["pairs"]))
        if s["single"]:
            out.append("one-channel lines (all ranks the same channel): " + ", ".join(f"ch{c}" for c in s["single"])
                       + " (a channel 0 line can't be seen: its words are all zero)")
        out.append("sensor pins: " + ", ".join(s["pins"]))
    else:
        out.append("sensor lines: not found")
    k = r["key_table"]
    if not k:
        out.append("key table: not found")
    else:
        out.append(f"key table at {k['table_at']} (lookup at {k['lookup_at']}): "
                   f"{k['entries_read']} of {KEY_TABLE_LEN} entries in this file"
                   + ("" if k["complete"] else " (cut off: the full stock file has the rest)"))
        cols = {}
        for e in k["slots"]:
            cols.setdefault(e["column"], []).append(f"{e['line']}:{e['key']}")
        for col in sorted(cols):
            out.append(f"  column {col:2d}: " + "  ".join(cols[col]))
    out.append("Evidence only: the line -> sensor order is remapped at run time and is not settled here.")
    return "\n".join(out)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("file", type=Path)
    ap.add_argument("--base", type=lambda s: int(s, 0))
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    try:
        code, base = load(a.file, a.base)
    except (OSError, ValueError, KeyError, struct.error) as e:
        print(f"bytech_scanmap: {e}", file=sys.stderr)
        return 2
    r = scan(code, base)
    print(json.dumps(r, indent=1) if a.json else text(r))
    return 0


if __name__ == "__main__":
    sys.exit(main())

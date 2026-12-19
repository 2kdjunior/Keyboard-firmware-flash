#!/usr/bin/env python3
"""Witmod W669 boards (AULA WIN 60 / 68 HE standard, KP-TE153, Redragon K673 /
K686 / K552-M): take the stock firmware out of the maker's updater .exe, and
put the owner's stock info block into a Soul W669 image.

    python3 -I tools/w669_extract.py UPDATER.exe [-o stock.bin] [--json]
    python3 -I tools/w669_extract.py UPDATER.exe --soul build/w669-at32/w669-at32.bin -o soul-mine.bin

The updater is only READ, as data: it is never run, and nothing in it is
trusted until it passes the checks below. AULA's updater (UpgradeToolPro)
keeps the W669 bootloader and the program back to back, unencrypted, as a
256 KB flash image (levifrsn63/win68he-re docs/NOTES.md; PashOK7/HallJoy):
WIN 68 HE 3.14.30 at file offsets 0x2CFE08 (bootloader) / 0x2D3E08 (program).
The search here does not rely on those offsets. A candidate is kept only if:
  - 0xC000 bytes into the program sits the bootloader's header 0x5AA57733 and
    a pointer to an info block inside the program,
  - the info block has 0x5AA5FFFF at +0x50 and an ID string with "W669",
  - the program starts with a Cortex-M vector table (stack in RAM, reset
    handler in the program, Thumb).
The program's end: from the table of known files (length and SHA-256 that a
public project checked on a real keyboard), else the last byte before the
first 2 KB run of 0x00 / 0xFF (Witmod's identity sector 0x08021800-
0x08021FFF does not count), up to the end of that 2 KB sector. Erased bytes
(0xFF) at the end are dropped: the bootloader erased them already.

Same rules as app/w669.mjs (the program the owner runs); app/tests/
w669_check.mjs checks both against each other.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import struct
import sys

APP_BASE = 0x08004000
HEADER_ADDR = 0x08010000
HEADER_OFF = HEADER_ADDR - APP_BASE          # 0xC000
HEADER_MAGIC = 0x5AA57733
INFO_MAGIC = 0x5AA5FFFF
KEEP_START, KEEP_END = 0x08021800, 0x08022000
FLASH_END = 0x08040000
APP_MAX = FLASH_END - APP_BASE                # 0x3C000
SECTOR = 0x800
SOUL_MAGIC = 0x4C554F53                       # "SOUL" (include/soul_vendor.h)
SOUL_INFO = 0x08010040                        # Soul's info block (soul_vendor.h)

# Files a public project checked on a real keyboard: (model, version) -> length, sha256
# levifrsn63/win68he-re webui/src/flash.ts (stock restore of the WIN 68 HE, run on the board)
KNOWN = {
    ("SI2828HEARGB", "V3.14.30"): (0x22ED4, "bd8b3ee099fb3c2b1601b4f6f93792a029998e3e7c942a9c09dd3b0321bf1d5a"),
}
# The WIN 68 HE's boot keys (S + G + C), as its bootloader's mask: [ADC input] bit = phase
WIN68_BOOT_KEYS = bytes([0x00, 0x00, 0x08, 0x00, 0x10, 0x08] + [0] * 10)


def u32(b: bytes, o: int) -> int:
    return struct.unpack_from("<I", b, o)[0]


def soul_crc(words) -> int:
    """STM32-style CRC-32 (fw/src/soul_rescue.c soul_image_crc_sw)."""
    crc = 0xFFFFFFFF
    for w in words:
        crc ^= w
        for _ in range(32):
            crc = ((crc << 1) ^ 0x04C11DB7) & 0xFFFFFFFF if crc & 0x80000000 else (crc << 1) & 0xFFFFFFFF
    return crc


def parse_id(raw: bytes) -> dict:
    text = raw.split(b"\0", 1)[0].decode("ascii", "replace")
    parts = text.split(",")
    model = parts[4] if len(parts) > 4 else ""
    version = parts[5] if len(parts) > 5 else ""
    return {"id": text, "model": model, "version": version}


def check_app(app: bytes) -> list[str]:
    """Why `app` (bytes for 0x08004000) is not a W669 program; [] if it is."""
    errs = []
    if len(app) < HEADER_OFF + 8:
        return ["too short to reach the bootloader's header at 0x08010000"]
    if len(app) > APP_MAX:
        errs.append("longer than the chip")
    sp, reset = u32(app, 0), u32(app, 4)
    if not (0x20000000 < sp <= 0x20018000 and sp % 4 == 0):
        errs.append(f"stack 0x{sp:08X} not in the chip's RAM")
    if not (reset & 1 and APP_BASE <= reset < APP_BASE + len(app)):
        errs.append(f"reset handler 0x{reset:08X} not in the program")
    if u32(app, HEADER_OFF) != HEADER_MAGIC:
        errs.append("no bootloader header (0x5AA57733) at 0x08010000")
        return errs
    info = u32(app, HEADER_OFF + 4)
    io = info - APP_BASE
    if not (0 <= io and io + 0x80 <= len(app)):
        errs.append(f"info block pointer 0x{info:08X} outside the program")
        return errs
    if u32(app, io + 0x50) != INFO_MAGIC:
        errs.append("info block magic (0x5AA5FFFF) missing")
    if b"W669" not in app[io:io + 0x50] and b"SOUL" not in app[io:io + 5]:
        errs.append("info block ID is not a W669 one")
    return errs


def info_of(app: bytes) -> dict:
    io = u32(app, HEADER_OFF + 4) - APP_BASE
    d = parse_id(app[io:io + 0x50])
    flags, thr = u32(app, io + 0x54), u32(app, io + 0x58)
    boot = app[io + 0x70:io + 0x80]
    d.update({"info_addr": f"0x{io + APP_BASE:08X}", "flags": f"0x{flags:08X}", "threshold": thr,
              "mux_board": bool(flags & 1), "pb8_strap": bool(flags & (1 << 19)),
              "boot_keys_mask": boot.hex(), "boot_keys": "S + G + C" if boot == WIN68_BOOT_KEYS else None})
    return d


def app_end(blob: bytes, start: int) -> int:
    """Length of the program at blob[start:] (see the module text)."""
    limit = min(len(blob), start + APP_MAX)
    keep0, keep1 = start + KEEP_START - APP_BASE, start + KEEP_END - APP_BASE
    i = start + HEADER_OFF
    last = i
    run = 0
    while i < limit:
        if keep0 <= i < keep1:
            i = keep1
            continue
        if blob[i] in (0x00, 0xFF):
            run += 1
            if run >= SECTOR:
                break
        else:
            run = 0
            last = i
        i += 1
    end = last + 1 - start
    end = min((end + SECTOR - 1) // SECTOR * SECTOR, limit - start)
    while end > 0 and blob[start + end - 1] == 0xFF:
        end -= 1
    return (end + 3) & ~3


def find_stock(exe: bytes) -> list[dict]:
    """Every W669 program in the updater, checked (see the module text)."""
    out = []
    magic = struct.pack("<I", HEADER_MAGIC)
    at = exe.find(magic)
    while at >= 0:
        start = at - HEADER_OFF
        if start >= 0 and start % 4 == 0:
            head = exe[start:start + min(APP_MAX, len(exe) - start)]
            if not check_app(head):
                info = info_of(head)
                known = KNOWN.get((info["model"], info["version"]))
                length = app_end(exe, start)
                verified = False
                if known and len(exe) - start >= known[0] and \
                        hashlib.sha256(exe[start:start + known[0]]).hexdigest() == known[1]:
                    length, verified = known[0], True
                app = exe[start:start + length]
                bl = exe[start - 0x4000:start] if start >= 0x4000 else b""
                has_bl = len(bl) == 0x4000 and 0x20000000 < u32(bl, 0) <= 0x20018000 and \
                    0x08000000 <= u32(bl, 4) < APP_BASE
                out.append({"offset": start, "length": length, "sha256": hashlib.sha256(app).hexdigest(),
                            "known": verified, "bootloader_before": has_bl, **info})
        at = exe.find(magic, at + 4)
    return out


def personalize(soul: bytes, stock_app: bytes) -> bytes:
    """A Soul W669 image with the owner's stock info block (boot keys, flags,
    threshold, sensor mask) and "SOUL,<stock id>", its CRC worked out again."""
    errs = check_app(stock_app)
    if errs:
        raise ValueError("stock file: " + "; ".join(errs))
    b = bytearray(soul)
    if u32(b, HEADER_OFF) != HEADER_MAGIC or u32(b, HEADER_OFF + 4) != SOUL_INFO:
        raise ValueError("not a Soul W669 image (header at 0x08010000)")
    so = SOUL_INFO - APP_BASE
    io = u32(stock_app, HEADER_OFF + 4) - APP_BASE
    stock_id = stock_app[io:io + 0x50].split(b"\0", 1)[0]
    new_id = (b"SOUL," + stock_id)[:0x4F]
    b[so:so + 0x50] = new_id + bytes(0x50 - len(new_id))
    b[so + 0x50:so + 0x80] = stock_app[io + 0x50:io + 0x80]
    h = next((o for o in range(0x100, 0x400, 4) if u32(b, o) == SOUL_MAGIC), None)
    if h is None:
        raise ValueError("no SOUL image header")
    length = u32(b, h + 4)
    if length % 4 or length > len(b):
        raise ValueError("SOUL image header length")
    words = list(struct.unpack_from(f"<{length // 4}I", b, 0))
    words[h // 4 + 1] = 0
    words[h // 4 + 2] = 0
    struct.pack_into("<I", b, h + 8, soul_crc(words))
    return bytes(b)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("updater", help="the maker's updater .exe (or a bare program .bin for 0x08004000)")
    ap.add_argument("-o", "--out")
    ap.add_argument("--soul", help="a Soul W669 image to give this keyboard's info block")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    data = open(a.updater, "rb").read()
    if data[:2] == b"MZ":
        found = find_stock(data)
    else:
        errs = check_app(data)
        found = [] if errs else [{"offset": 0, "length": len(data), "sha256": hashlib.sha256(data).hexdigest(),
                                  "known": False, "bootloader_before": False, **info_of(data)}]
        if errs:
            print("not a W669 program: " + "; ".join(errs), file=sys.stderr)
    if a.json:
        print(json.dumps(found, indent=2))
    else:
        for f in found:
            print(f"W669 program at file offset 0x{f['offset']:X}: {f['length']} bytes, {f['id']}, "
                  f"{'known file' if f['known'] else 'NOT in the table of known files'}, sha256 {f['sha256']}")
    if len(found) != 1:
        sys.exit(f"{len(found)} W669 programs found: need exactly one")
    f = found[0]
    stock = data[f["offset"]:f["offset"] + f["length"]]
    if a.soul:
        out = personalize(open(a.soul, "rb").read(), stock)
        if a.out:
            open(a.out, "wb").write(out)
            print(f"wrote {a.out}: Soul with this keyboard's info block ({f['model']})")
    elif a.out:
        open(a.out, "wb").write(stock)
        print(f"wrote {a.out}: stock program for 0x08004000")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Wrap a Soul BY build the way a Bytech "BY" update file is laid out.

The owner brings the stock update file for their own board (the firmware.bin
inside the maker's updater, or the same bytes from hubx). Nothing of it ships
with Soul. This tool reads it, checks that it parses as a BY file, and puts
Soul's raw.bin in place of the stock app:

  file 0x0000-0x7FFF   from the stock file, unchanged: the "KB" + UUID header
                       (with VID/PID) at 0x08008000 and the tags at
                       0x0800BFF8 / 0x0800C000
  file 0x8000-         Soul's raw.bin (linked at 0x08010000), then 0xFF
  trailer-             from the stock file, unchanged: the trailer tag
                       ("KB" + UUID at ~0x0802FFF1) and what follows it

Strict: anything that does not parse is refused, and a Soul build whose
SOULBY01 block does not say "may be offered" is refused unless --research is
given (for a bench board only; see docs/BYTECH.md).

  bytech_image.py info  STOCK.bin
  bytech_image.py check SOUL_raw.bin
  bytech_image.py wrap  STOCK.bin SOUL_raw.bin -o OUT.bin [--research]

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU General Public License as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later
version. See <https://www.gnu.org/licenses/>.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import struct
import sys
from pathlib import Path

FILE_BASE = 0x08008000          # file offset 0
APP_OFF = 0x8000                 # 0x08010000: the app's vector table
TAG_OFFS = (0x0000, 0x3FF8, 0x4000)
TAG_LEN = 8
WINDOW_END = 0x08040000 - FILE_BASE   # sector 6 on is Soul's settings
TRAILER_MIN = 0x20000            # 0x08028000: the trailer sits near 0x0802FFF1
TRAILER_MARGIN = 0x10            # Soul ends at least this far before it
MIN_SIZE, MAX_SIZE = 0x20000, WINDOW_END
RAM_LO, RAM_HI = 0x20000000, 0x20020000   # SRAM1+2 (CCM not used for a stack)

SOUL_MAGIC = 0x4C554F53          # "SOUL"
SOUL_VENDOR_BYTECH = 4
BY_MAGIC = b"SOULBY01"
FLAG_OFFER, FLAG_BOARD, FLAG_HS_PHY = 1, 2, 4


class BadImage(ValueError):
    pass


def _crc(words, skip):
    crc = 0xFFFFFFFF
    for i, w in enumerate(words):
        crc ^= 0 if i in skip else w
        for _ in range(32):
            crc = ((crc << 1) ^ 0x04C11DB7) & 0xFFFFFFFF if crc & 0x80000000 else (crc << 1) & 0xFFFFFFFF
    return crc


def _vectors(b: bytes, where: str, hi: int):
    if len(b) < 8:
        raise BadImage(f"{where}: no vector table")
    sp, reset = struct.unpack_from("<II", b, 0)
    if not (RAM_LO < sp <= RAM_HI and sp % 4 == 0):
        raise BadImage(f"{where}: stack pointer {sp:#010x} is not in RAM")
    if not (reset & 1 and 0x08010000 < reset < hi):
        raise BadImage(f"{where}: reset vector {reset:#010x} is not Thumb code in the app")
    return sp, reset


def tag_hits(data: bytes, tag: bytes, lo: int, hi: int) -> list[int]:
    out, i = [], data.find(tag, lo, hi)
    while i >= 0:
        out.append(i)
        i = data.find(tag, i + 1, hi)
    return out


def parse_stock(data: bytes) -> dict:
    """A BY update file, or BadImage. Offsets are file offsets (0 = 0x08008000)."""
    if not MIN_SIZE <= len(data) <= MAX_SIZE:
        raise BadImage(f"stock file is {len(data)} bytes; a BY file is {MIN_SIZE:#x}-{MAX_SIZE:#x}")
    if data[:2] != b"KB":
        raise BadImage('stock file does not start with "KB" (the BY header)')
    if data[2] not in (0x11, 0x12):
        raise BadImage(f"UUID starts {data[2]:#04x}; BY UUIDs start 0x11 or 0x12")
    tag = bytes(data[:TAG_LEN])
    for off in TAG_OFFS[1:]:
        if data[off:off + TAG_LEN] != tag:
            raise BadImage(f"the KB + UUID tag is not repeated at file {off:#06x}")
    vid, pid = struct.unpack_from("<HH", data, TAG_LEN)
    sp, reset = _vectors(data[APP_OFF:], "stock app", FILE_BASE + len(data))
    hits = tag_hits(data, tag, APP_OFF, len(data))
    if len(hits) != 1:
        raise BadImage(f"the trailer tag appears {len(hits)} times after the app start (need exactly 1)")
    trailer = hits[0]
    if not TRAILER_MIN <= trailer <= WINDOW_END - TAG_LEN:
        raise BadImage(f"trailer at file {trailer:#x} ({FILE_BASE + trailer:#010x}) is outside "
                       f"{FILE_BASE + TRAILER_MIN:#010x}-{0x08040000 - TAG_LEN:#010x}")
    return {
        "uuid": tag[2:].hex(), "vid": vid, "pid": pid, "tag": tag, "size": len(data),
        "trailer": trailer, "trailer_addr": FILE_BASE + trailer, "app_sp": sp, "app_reset": reset,
    }


def parse_soul(raw: bytes) -> dict:
    """A Soul BY raw.bin (linked at 0x08010000), or BadImage."""
    if len(raw) < 0x400 or len(raw) % 4:
        raise BadImage(f"Soul image is {len(raw)} bytes (not a whole Soul build)")
    _vectors(raw, "Soul image", 0x08010000 + len(raw))
    at = None
    for o in range(0x40, 0x400, 4):
        magic, length, crc, vendor = struct.unpack_from("<IIII", raw, o)
        if magic == SOUL_MAGIC and vendor == SOUL_VENDOR_BYTECH:
            at = o
            break
    if at is None:
        raise BadImage("no Soul image block for Bytech (vendor 4): not a soul-bytech build")
    magic, length, crc, vendor = struct.unpack_from("<IIII", raw, at)
    if length != len(raw):
        raise BadImage(f"image block says {length} bytes, the file has {len(raw)}")
    words = struct.unpack(f"<{len(raw) // 4}I", raw)
    if _crc(words, {at // 4 + 1, at // 4 + 2}) != crc:
        raise BadImage("Soul image CRC does not match (damaged file)")
    info = raw.find(BY_MAGIC, at, at + 0x40)
    if info < 0:
        raise BadImage("no SOULBY01 block after the image block")
    flags, window_end = struct.unpack_from("<II", raw, info + 8)
    if window_end != 0x08040000:
        raise BadImage(f"SOULBY01 window end {window_end:#x} is not 0x08040000")
    return {"size": len(raw), "crc": crc, "flags": flags, "offer": bool(flags & FLAG_OFFER),
            "board": bool(flags & FLAG_BOARD), "hs_phy": bool(flags & FLAG_HS_PHY)}


def wrap(stock: bytes, raw: bytes, research: bool = False) -> tuple[bytes, dict]:
    st, so = parse_stock(stock), parse_soul(raw)
    if not so["offer"] and not research:
        raise BadImage("this Soul build is research-only (SOULBY01 offer flag clear): "
                       "it is not for owners; see docs/BYTECH.md")
    if not so["board"] and not research:
        raise BadImage("this Soul build has no pin map for any board")
    end = APP_OFF + len(raw)
    if end > st["trailer"] - TRAILER_MARGIN:
        raise BadImage(f"Soul ends at {FILE_BASE + end:#010x}, too close to the trailer at "
                       f"{st['trailer_addr']:#010x}")
    out = bytearray(stock[:APP_OFF]) + raw + b"\xff" * (st["trailer"] - end) + stock[st["trailer"]:]
    out = bytes(out)
    # What the firmware itself will look for: the header, and the trailer exactly
    # once between the end of Soul and 0x08040000
    again = parse_stock(out)
    hits = tag_hits(out, st["tag"], (end + 3) & ~3, WINDOW_END)
    if again["trailer"] != st["trailer"] or hits != [st["trailer"]] or out[APP_OFF:end] != raw:
        raise BadImage("wrapped file did not come out as planned")
    manifest = {
        "uuid": st["uuid"], "vid": f"{st['vid']:04X}", "pid": f"{st['pid']:04X}",
        "trailer": f"{st['trailer_addr']:#010x}", "soul_size": so["size"], "soul_crc": f"{so['crc']:#010x}",
        "research": not so["offer"], "board": so["board"], "hs_phy": so["hs_phy"],
        "stock_sha256": hashlib.sha256(stock).hexdigest(), "soul_sha256": hashlib.sha256(raw).hexdigest(),
        "out_sha256": hashlib.sha256(out).hexdigest(), "out_size": len(out),
    }
    return out, manifest


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("info", help="parse a stock BY update file")
    p.add_argument("stock", type=Path)
    p = sub.add_parser("check", help="parse a Soul BY raw.bin")
    p.add_argument("soul", type=Path)
    p = sub.add_parser("wrap", help="Soul raw.bin in a stock file's frame")
    p.add_argument("stock", type=Path)
    p.add_argument("soul", type=Path)
    p.add_argument("-o", "--out", type=Path, required=True)
    p.add_argument("--research", action="store_true",
                   help="allow a research-only build (bench board with a way back only)")
    a = ap.parse_args(argv)
    try:
        if a.cmd == "info":
            st = parse_stock(a.stock.read_bytes())
            st["tag"] = st["tag"].hex()
            print(json.dumps({k: (f"{v:#x}" if isinstance(v, int) and k != "size" else v)
                              for k, v in st.items()}, indent=1))
        elif a.cmd == "check":
            print(json.dumps(parse_soul(a.soul.read_bytes()), indent=1))
        else:
            out, man = wrap(a.stock.read_bytes(), a.soul.read_bytes(), a.research)
            a.out.write_bytes(out)
            a.out.with_suffix(".json").write_text(json.dumps(man, indent=1) + "\n")
            print(f"wrote {a.out} ({len(out)} bytes) for UUID {man['uuid']} "
                  f"{man['vid']}:{man['pid']}, trailer {man['trailer']}")
            if man["research"]:
                print("RESEARCH BUILD: for a bench board with a known way back only")
    except (BadImage, OSError) as e:
        print(f"refused: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

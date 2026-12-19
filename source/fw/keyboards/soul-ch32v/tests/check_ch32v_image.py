#!/usr/bin/env python3
# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.

"""Check Soul CH32V images the way a PC-side flasher should (docs/CH32V.md,
"Image layout"), without the build's own symbols.

    python3 fw/keyboards/soul-ch32v/tests/check_ch32v_image.py [build/<kb>/<kb>.bin ...]

With no argument: the four soul-ch32v builds. For each image and its .json:
  - entry 0 is a 32-bit `jal x0` that lands inside the image
  - the 32-byte info block at 0x1A0: magic, version 1, flags (bare at
    offset 0, vendor otherwise; offer bit as the .json says), RAM, origin,
    size = file size, CRC-32 (zlib, CRC field 0) matches
  - Soul's own pages lie after the image and inside 192 KB
  - no option-byte unlock key in the image
  - the .json agrees (address, size, max size, CRC, sha256)
Also: a damaged copy (one byte changed, or cut short) is refused.
"""

from __future__ import annotations

import hashlib
import json
import struct
import sys
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
INFO_AT = 0x1A0
FAILS: list[str] = []


def check(ok: bool, what: str) -> None:
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok:
        FAILS.append(what)


def parse(img: bytes) -> dict | str:
    """What a flasher must check before writing. A string = refused."""
    if len(img) < INFO_AT + 32 or len(img) % 4:
        return "too short / not whole words"
    ins = struct.unpack_from("<I", img, 0)[0]
    if ins & 0xFFF != 0x06F:
        return "does not start with jal x0"
    imm = (((ins >> 31) & 1) << 20) | (((ins >> 12) & 0xFF) << 12) | (((ins >> 20) & 1) << 11) | \
          (((ins >> 21) & 0x3FF) << 1)
    imm -= (imm & (1 << 20)) << 1
    if not INFO_AT + 32 <= imm < len(img):
        return "entry jump leaves the image"
    if img[INFO_AT:INFO_AT + 8] != b"SOULCH32":
        return "no SOULCH32 block"
    ver, flags, ram_kb, origin, size, crc, s_from, s_end = struct.unpack_from("<BBHIIIII", img, INFO_AT + 8)
    if ver != 1:
        return f"unknown version {ver}"
    if size != len(img):
        return f"size field {size} != file {len(img)}"
    body = bytearray(img)
    struct.pack_into("<I", body, INFO_AT + 20, 0)
    if zlib.crc32(bytes(body)) & 0xFFFFFFFF != crc:
        return "CRC mismatch"
    if bool(flags & 1) != (origin == 0) or bool(flags & 2) != (origin != 0):
        return "flags do not match the origin"
    if not origin + size <= s_from < s_end <= 0x30000 or s_from % 4096 or s_end % 4096:
        return "own pages overlap the image or leave 192 KB"
    for key in (0x08192A3B, 0x4C5D6E7F):
        if struct.pack("<I", key) in img:
            return "option byte key in the image"
    return {"flags": flags, "ram_kb": ram_kb, "origin": origin, "size": size, "crc": crc,
            "from": s_from, "end": s_end}


def check_image(path: Path) -> None:
    print(f"== {path.name}")
    img = path.read_bytes()
    info = parse(img)
    check(isinstance(info, dict), f"image accepted ({info if isinstance(info, str) else 'info block good'})")
    if not isinstance(info, dict):
        return
    meta = json.loads(path.with_suffix(".json").read_text())
    check(meta["flash_address"] == f"{0x08000000 + info['origin']:#010x}", f"address {meta['flash_address']}")
    check(meta["size"] == info["size"] and meta["max_size"] == info["from"] - info["origin"],
          f"size {info['size']} of at most {meta['max_size']}")
    check(meta["crc32"] == f"{info['crc']:#010x}" and meta["sha256"] == hashlib.sha256(img).hexdigest(),
          "CRC-32 and SHA-256 as the .json says")
    check(meta["ram_kb"] == info["ram_kb"] and meta["offer"] == bool(info["flags"] & 4),
          f"RAM {info['ram_kb']} KB, offered: {meta['offer']}")
    check(meta["route"] == ("wch-isp" if info["origin"] == 0 else "vendor-bootloader"), f"route {meta['route']}")
    bad = bytearray(img)
    bad[len(bad) // 2] ^= 0x01
    check(isinstance(parse(bytes(bad)), str), "a one-bit change is refused")
    check(isinstance(parse(img[:-4]), str), "a cut-short copy is refused")


def main() -> None:
    args = sys.argv[1:] or [f"build/{k}/{k}.bin" for k in
                            ("soul-ch32v", "soul-ch32v-96k", "soul-ch32v-xsyd", "soul-ch32v-mchose")]
    for a in args:
        p = Path(a)
        check_image(p if p.is_absolute() else ROOT / p)
    print(f"\n{len(FAILS)} failed" if FAILS else "\nall checks passed")
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    main()

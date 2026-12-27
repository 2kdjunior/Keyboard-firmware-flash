"""Movable Soul images (fw/include/soul_any.h, docs/ANY-CHIP.md).

The same object files are linked at two start addresses (and two settings
addresses). The words that differ are the ones that hold an address: that list
is the relocation table, and every one of them must differ by exactly the
distance moved, or the build stops. Then the image is linked for real at a few
other addresses, and applying the table must give each of those files byte for
byte. app/anyfw.mjs does the same in the program.
"""

from __future__ import annotations

import base64
import hashlib
import json
import struct
from pathlib import Path


def pack_relocs(offsets: list[int]) -> str:
    """Word offsets, sorted, as LEB128 gaps in base64"""
    out = bytearray()
    last = -4
    for o in offsets:
        gap = (o - last) // 4 - 1
        last = o
        while gap >= 0x80:
            out.append(gap & 0x7F | 0x80)
            gap >>= 7
        out.append(gap)
    return base64.b64encode(bytes(out)).decode()


def moved(a: bytes, b: bytes, by: int, what: str) -> list[int]:
    """Offsets of the words that differ, each by exactly `by` (whose low byte
    is 0: then only one place fits each). Most are aligned; a packed table
    (src/migration.c) may hold some that are not."""
    if len(a) != len(b):
        raise SystemExit(f"movable: moving the {what} changed the size ({len(a)} -> {len(b)})")
    assert by & 0xFF == 0 and by & 0xFF00
    out = []
    i = 0
    while i < len(a):
        if a[i] == b[i]:
            i += 1
            continue
        at = i - 1
        x, y = (struct.unpack_from("<I", d, at)[0] for d in (a, b)) if at >= 0 and at + 4 <= len(a) else (0, 0)
        if (y - x) & 0xFFFFFFFF != by & 0xFFFFFFFF:
            raise SystemExit(f"movable: {i:#x} ({x:#010x} -> {y:#010x}) does not move with the {what}")
        out.append(at)
        i = at + 4
    return out


def apply(img: bytes, relocs: list[int], by: int) -> bytearray:
    out = bytearray(img)
    for o in relocs:
        v = struct.unpack_from("<I", out, o)[0]
        struct.pack_into("<I", out, o, (v + by) & 0xFFFFFFFF)
    return out


def crc32_words(data: bytes) -> int:
    """fw/src/soul_rescue.c soul_image_crc_sw"""
    crc = 0xFFFFFFFF
    for (w,) in struct.iter_unpack("<I", data):
        crc ^= w
        for _ in range(32):
            crc = ((crc << 1) ^ 0x04C11DB7) & 0xFFFFFFFF if crc & 0x80000000 else (crc << 1) & 0xFFFFFFFF
    return crc


def finish(img: bytes, info: dict, pages: int) -> bytes:
    """The settings block's page addresses, then length and CRC (nothing else
    filled in: no way back, both USB ports tried)"""
    out = bytearray(img)
    cfg, hdr = info["cfg_at"], info["image_at"]
    struct.pack_into("<II", out, cfg + 20, pages, pages + info["pages_size"])
    struct.pack_into("<II", out, hdr + 4, 0, 0)
    crc = crc32_words(bytes(out))
    struct.pack_into("<II", out, hdr + 4, len(out), crc)
    return bytes(out)


def build(kb: str, any_cfg: dict, link, symbols, out: Path, dest: Path, version: str) -> None:
    """link(app, pages) -> (raw image, elf path); symbols(elf) -> dict"""
    app0, pages0 = (int(any_cfg[k], 16) for k in ("link_app", "link_pages"))
    has_pages = any_cfg.get("layout") == "pages" and not any_cfg.get("run_time_pages")
    d_app, d_pages = int(any_cfg.get("app_step", "0x1200"), 16), 0x1000 * 3
    raw, elf = link(app0, pages0)
    syms = symbols(elf)
    raw += b"\xff" * (-len(raw) % 4)
    pad = lambda b: b + b"\xff" * (-len(b) % 4)  # noqa: E731
    r_app = moved(raw, pad(link(app0 + d_app, pages0)[0]), d_app, "start address")
    r_pages = moved(raw, pad(link(app0, pages0 + d_pages)[0]), d_pages, "settings address") if has_pages else []
    base = syms["g_pfnVectors"][0]
    assert base == app0, "vector table is not at the start"
    at = {n: syms[n][0] - base for n in ("soul_image", "soul_any_cfg")}
    assert struct.unpack_from("<I", raw, at["soul_image"])[0] == 0x4C554F53
    assert struct.unpack_from("<II", raw, at["soul_any_cfg"]) == (0x4C554F53, 0x31594E41)
    assert at["soul_any_cfg"] + 80 < 0x800, "the settings block is not near the start"
    # Never option-byte or whole-chip erase code (as the other builds check)
    for key in (0x08192A3B, 0x4C5D6E7F):
        assert struct.pack("<I", key) not in raw, f"option byte key {key:#010x} in the image"
    pages_size = sum(p[1] for p in any_cfg["pages"]) if has_pages else int(any_cfg["store_kb"]) * 1024
    info = {
        "format": "soul-any", "v": 1, "chip": any_cfg["chip"], "name": any_cfg["name"], "keyboard": kb,
        "version": version, "size": len(raw), "sha256": hashlib.sha256(raw).hexdigest(),
        "app": f"{app0:#010x}", "pages": f"{pages0:#010x}", "image_at": at["soul_image"], "cfg_at": at["soul_any_cfg"],
        "vtor_align": any_cfg.get("vtor_align", 512), "flash_base": any_cfg["flash_base"],
        "ram_kb": any_cfg["ram_kb"], "min_flash_kb": any_cfg["min_flash_kb"],
        "layout": any_cfg["layout"], "pages_size": pages_size,
        **{k: any_cfg[k] for k in ("page", "pages_list", "sectors", "store_kb", "needs_kb", "usb", "f_cpu") if k in any_cfg},
        "relocs": {k: pack_relocs([o for o in r if o % 4 == 0]) for k, r in (("app", r_app), ("pages", r_pages))},
        "odd": {k: [o for o in r if o % 4] for k, r in (("app", r_app), ("pages", r_pages))},
        "reloc_count": {"app": len(r_app), "pages": len(r_pages)},
    }
    if has_pages:
        info["pages_list"] = any_cfg["pages"]
    # The proof: real links somewhere else, and the moved image must be them
    proof = []
    (out / "proof").mkdir(exist_ok=True)
    for a, p in any_cfg["proof"]:
        a, p = int(a, 16), int(p, 16)
        real = pad(link(a, p)[0])
        mine = apply(apply(raw, r_app, a - app0), r_pages, p - pages0 if has_pages else 0)
        if real != bytes(mine):
            raise SystemExit(f"movable: the moved image is not the one linked at {a:#x} / {p:#x}")
        done = finish(real, info, p)
        (out / "proof" / f"{a:08x}-{p:08x}.bin").write_bytes(done)
        proof.append({"app": f"{a:#010x}", "pages": f"{p:#010x}", "sha256": hashlib.sha256(done).hexdigest()})
    info["proof"] = proof
    link(app0, pages0)  # leave firmware.elf at the address the tests expect
    done = finish(raw, info, pages0)
    (out / "firmware.bin").write_bytes(done)
    dest.mkdir(parents=True, exist_ok=True)
    stem = any_cfg.get("file", any_cfg["chip"])
    (dest / f"{stem}.bin").write_bytes(raw)
    (dest / f"{stem}.json").write_text(json.dumps(info, indent=1) + "\n")
    print(f"movable image: {dest / stem}.bin, {len(raw)} bytes, {len(r_app)} words move with the start "
          f"address, {len(r_pages)} with the settings; {len(proof)} real links elsewhere match byte for byte")

#!/usr/bin/env python3
"""Soul overlay for Sonix SN34F280 keyboards: build it, add it to a stock image.

The overlay keeps the maker's whole firmware and adds Soul's Quick Stop and
Multi-tap through ONE changed instruction in the stock main loop plus code
in empty flash. See docs/SONIX.md and fw/overlay/sonix/sonix_overlay.c.

  python3 tools/sonix_overlay.py build
      compile fw/overlay/sonix/* and write app/firmware/sonix/soul-sonix-overlay.json
  python3 tools/sonix_overlay.py patch --stock STOCK.bin --out OUT.bin \
          [--qstop ad,ws] [--qstop-ms 40] [--multi f:3:20] [--bypass esc|none]
      add the overlay to YOUR OWN stock image (never shipped with Soul)
  python3 tools/sonix_overlay.py check --stock STOCK.bin --patched OUT.bin
      prove that only the allowed bytes changed and the image is still whole
  python3 tools/sonix_overlay.py extract --exe UPDATER.exe --out STOCK.bin
      take the stock image out of the maker's updater (.exe is only read)

Only images listed in RECIPES are patched: every stock address is tied to one
exact file (SHA-256). Facts per recipe come from cvanelteren/OpenAula
(GPL-3.0): docs/FIRMWARE.md, docs/QMK_SHIM.md, docs/HE_ALGORITHM.md,
tools/patches/make_layer_overlay_patch.py. GPL-3.0-or-later.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "fw" / "overlay" / "sonix"
OUT_JSON = ROOT / "app" / "firmware" / "sonix" / "soul-sonix-overlay.json"
TOOLCHAIN = Path("/home/claude/toolchains/xpack-arm-none-eabi-gcc-14.2.1-1.1/bin")

IMAGE_SIZE = 0x7E000        # user flash: 504 pages of 1 KB; the ISP loader is above
FOOTER_AT = 0x7DFFC
FOOTER = bytes.fromhex("5555aaaa")
RAM_START, RAM_END = 0x20000000, 0x20008000
CFG_SIZE = 64
CFG_MAGIC = 0x564F5853      # "SXOV"
OVERLAY_VERSION = "1.0.0"

# One entry per exact stock image. Addresses: OpenAula (see module docstring).
RECIPES = [
    {
        "id": "aula-mini60hepro-v1.53",
        "name": "AULA MINI 60 HE PRO, firmware V1.53",
        "vid": 0x0C45, "pids": [0x80A2, 0x80B2],
        "sha256": "5180465cfe61c32c36505f6eabe4d51f42111ad3690ab511f2e57f322dca96d4",
        "size": IMAGE_SIZE,
        "sp": 0x20007570, "reset": 0x00000205,
        "cave": [0x17200, 0x1000],
        # the stock main loop `bl 0x6090` (0x13FEC: bl 0x6090; bl 0x1020; b 0x13FEC)
        "hook": {"at": 0x13FEC, "stockTarget": 0x6090},
        # electrical key index -> default HID keycode
        "defaultMap": {"at": 0x14AAC, "len": 126,
                       "sanity": {"4": 0xE1, "11": 0x04, "53": 0x2C, "108": 0xE5}},
        "ram": {"state": [0x20007580, 0x20007780]},
        "source": "cvanelteren/OpenAula docs/QMK_SHIM.md, docs/HE_ALGORITHM.md (overlay on this image run on hardware 2026-06-20)",
    },
]

HID = {chr(ord("a") + i): 0x04 + i for i in range(26)}
HID.update({str(i): 0x1E + i - 1 for i in range(1, 10)})
HID.update({"0": 0x27, "enter": 0x28, "esc": 0x29, "backspace": 0x2A, "tab": 0x2B,
            "space": 0x2C, "lctrl": 0xE0, "lshift": 0xE1, "lalt": 0xE2,
            "rshift": 0xE5, "up": 0x52, "down": 0x51, "left": 0x50, "right": 0x4F})
HID.update({f"f{i}": 0x3A + i - 1 for i in range(1, 13)})


class Refused(Exception):
    """Something does not match: nothing is written."""


def checksum16(data: bytes) -> int:
    """The Sonix ISP's program checksum: 16-bit sum of little-endian words."""
    n = len(data) // 2
    s = sum(struct.unpack(f"<{n}H", data[: n * 2]))
    if len(data) & 1:
        s += data[-1]
    return s & 0xFFFF


# ---- Thumb-2 BL encode / decode ----------------------------------------------
def encode_bl(frm: int, to: int) -> bytes:
    off = to - (frm + 4)
    if off & 1:
        raise Refused("BL target must be halfword aligned")
    imm = off >> 1
    if not -(1 << 23) <= imm < (1 << 23):
        raise Refused("BL out of range")
    imm &= (1 << 24) - 1
    s, i1, i2 = (imm >> 23) & 1, (imm >> 22) & 1, (imm >> 21) & 1
    j1, j2 = (1 ^ i1 ^ s) & 1, (1 ^ i2 ^ s) & 1
    h1 = 0xF000 | (s << 10) | ((imm >> 11) & 0x3FF)
    h2 = 0xD000 | (j1 << 13) | (j2 << 11) | (imm & 0x7FF)
    return struct.pack("<HH", h1, h2)


def decode_bl(frm: int, b: bytes):
    h1, h2 = struct.unpack("<HH", b)
    if (h1 & 0xF800) != 0xF000 or (h2 & 0xD000) != 0xD000:
        return None
    s = (h1 >> 10) & 1
    j1, j2 = (h2 >> 13) & 1, (h2 >> 11) & 1
    i1, i2 = 1 ^ (j1 ^ s), 1 ^ (j2 ^ s)
    imm = (s << 23) | (i1 << 22) | (i2 << 21) | ((h1 & 0x3FF) << 11) | (h2 & 0x7FF)
    if s:
        imm -= 1 << 24
    return frm + 4 + (imm << 1)


# ---- image checks --------------------------------------------------------------
def check_image(img: bytes, what: str = "image") -> dict:
    """A whole SN34F280 user image as the maker's updater writes it."""
    if len(img) != IMAGE_SIZE:
        raise Refused(f"{what}: {len(img)} bytes, a SN34F280 image is {IMAGE_SIZE} (0x7E000)")
    sp, reset = struct.unpack_from("<II", img, 0)
    if not (RAM_START < sp <= RAM_END) or sp & 3:
        raise Refused(f"{what}: stack pointer 0x{sp:08X} is not in the chip's 32 KB of RAM")
    if not (reset & 1) or not (0x100 <= reset < IMAGE_SIZE):
        raise Refused(f"{what}: start address 0x{reset:08X} is not Thumb code inside the image")
    if img[FOOTER_AT:FOOTER_AT + 4] != FOOTER:
        raise Refused(f"{what}: the end mark 55 55 AA AA at 0x7DFFC is missing")
    return {"sp": sp, "reset": reset, "sha256": hashlib.sha256(img).hexdigest(),
            "checksum16": checksum16(img)}


def find_recipe(img: bytes, recipes=None):
    digest = hashlib.sha256(img).hexdigest()
    for r in recipes or RECIPES:
        if r["sha256"] == digest:
            return r
    return None


def default_map(img: bytes, r: dict) -> bytes:
    dm = r["defaultMap"]
    tab = img[dm["at"]:dm["at"] + dm["len"]]
    for k, v in dm["sanity"].items():
        if tab[int(k)] != v:
            raise Refused(f"key table check failed at index {k}: 0x{tab[int(k)]:02X} != 0x{v:02X}")
    return tab


def index_of(tab: bytes, kc: int, name: str) -> int:
    hits = [i for i, v in enumerate(tab) if v == kc]
    if len(hits) != 1:
        raise Refused(f"key '{name}' is {'not on this keyboard' if not hits else 'on more than one key'}")
    return hits[0]


# ---- settings block --------------------------------------------------------------
def make_cfg(tab: bytes, qstop=(), qstop_ms=40, multi=(), bypass="esc") -> bytes:
    """qstop: [("a","d"),...]; multi: [("f",count,gap)]; bypass: key name or None."""
    if len(qstop) > 4 or len(multi) > 4:
        raise Refused("at most 4 Quick Stop pairs and 4 Multi-tap keys")
    if not 1 <= qstop_ms <= 150:
        raise Refused("Quick Stop time must be 1-150 ms")
    flags = 0
    pairs = b""
    for a, b in qstop:
        ka, kb = HID[a], HID[b]
        pairs += bytes([index_of(tab, ka, a), index_of(tab, kb, b), ka, kb])
        flags |= 0x01
    pairs += b"\xff\xff\x00\x00" * (4 - len(qstop))
    mt = b""
    for name, count, gap in multi:
        if not 2 <= count <= 8 or not 5 <= gap <= 50:
            raise Refused("Multi-tap: 2-8 presses, 5-50 ms apart")
        k = HID[name]
        mt += bytes([index_of(tab, k, name), k, count, gap])
        flags |= 0x02
    mt += b"\xff\x00\x00\x00" * (4 - len(multi))
    bidx = 0xFF
    if bypass:
        bidx = index_of(tab, HID[bypass], bypass)
        flags |= 0x04
    cfg = struct.pack("<IBBBB", CFG_MAGIC, 1, flags, qstop_ms, bidx) + pairs + mt
    return cfg.ljust(CFG_SIZE, b"\x00")


def check_cfg(cfg: bytes) -> None:
    magic, ver, flags, ms, bidx = struct.unpack_from("<IBBBB", cfg, 0)
    if magic != CFG_MAGIC or ver != 1 or flags & ~0x07 or not 1 <= ms <= 150:
        raise Refused("overlay settings block is not valid")


# ---- build ------------------------------------------------------------------------
def tool(name: str) -> str:
    p = shutil.which(name) or (str(TOOLCHAIN / name) if (TOOLCHAIN / name).exists() else None)
    if not p:
        raise SystemExit(f"missing tool: {name}")
    return p


def build(out_json: Path = OUT_JSON, recipe: dict = RECIPES[0]) -> dict:
    gcc, objcopy, nm, size = (tool(f"arm-none-eabi-{t}") for t in ("gcc", "objcopy", "nm", "size"))
    with tempfile.TemporaryDirectory() as td:
        elf, blob = Path(td) / "o.elf", Path(td) / "o.bin"
        subprocess.run([gcc, "-mcpu=cortex-m0", "-mthumb", "-Os", "-Wall", "-Wextra", "-Werror",
                        "-ffreestanding", "-fno-builtin", "-nostdlib", "-ffunction-sections",
                        "-fno-unwind-tables", "-fno-asynchronous-unwind-tables",
                        "-Wl,--gc-sections", "-T", SRC / "sonix_overlay.ld",
                        SRC / "sonix_hook.S", SRC / "sonix_overlay.c", "-o", elf], check=True)
        sec = subprocess.run([size, "-A", elf], check=True, capture_output=True, text=True).stdout
        for line in sec.splitlines():
            p = line.split()
            if len(p) >= 2 and p[0] in (".data", ".bss") and int(p[1]):
                raise SystemExit(f"overlay has {p[0]} ({p[1]} bytes): not allowed")
        syms = {}
        for line in subprocess.run([nm, elf], check=True, capture_output=True, text=True).stdout.splitlines():
            p = line.split()
            if len(p) == 3:
                syms[p[2]] = int(p[0], 16)
        subprocess.run([objcopy, "-O", "binary", "-j", ".text", elf, blob], check=True)
        data = blob.read_bytes()
    cave, cave_len = recipe["cave"]
    if syms["sx_cfg"] != cave:
        raise SystemExit("settings block is not at the start of the cave")
    if len(data) > cave_len:
        raise SystemExit(f"overlay too large: {len(data)} > {cave_len}")
    out = {
        "format": "soul-sonix-overlay", "version": OVERLAY_VERSION,
        "licence": "GPL-3.0-or-later",
        "base": cave, "entry": syms["sx_tick_entry"] & ~1, "cfgOffset": 0, "cfgSize": CFG_SIZE,
        "size": len(data), "sha256": hashlib.sha256(data).hexdigest(),
        "blob": base64.b64encode(data).decode(),
        "recipes": RECIPES,
    }
    out_json.parent.mkdir(parents=True, exist_ok=True)
    out_json.write_text(json.dumps(out, indent=1) + "\n")
    return out


def load_overlay(path: Path = OUT_JSON) -> dict:
    o = json.loads(path.read_text())
    o["bytes"] = base64.b64decode(o["blob"])
    if hashlib.sha256(o["bytes"]).hexdigest() != o["sha256"]:
        raise Refused("overlay file is damaged")
    return o


# ---- patch / check ------------------------------------------------------------------
def patch(stock: bytes, ov: dict, cfg_args: dict, recipes=None) -> tuple[bytes, dict]:
    info = check_image(stock, "stock file")
    r = find_recipe(stock, recipes or ov["recipes"])
    if not r:
        raise Refused("this stock file is not one Soul knows the addresses of "
                      f"(SHA-256 {info['sha256'][:16]}...). Each firmware version needs its own recipe.")
    if (info["sp"], info["reset"]) != (r["sp"], r["reset"]):
        raise Refused("vector table differs from the recipe")
    cave, cave_len = r["cave"]
    if ov["base"] != cave or ov["size"] > cave_len:
        raise Refused("overlay was built for another place in flash")
    if any(stock[cave:cave + cave_len]):
        raise Refused(f"flash 0x{cave:05X}-0x{cave + cave_len - 1:05X} is not empty in this file")
    at, tgt = r["hook"]["at"], r["hook"]["stockTarget"]
    if stock[at:at + 4] != encode_bl(at, tgt):
        raise Refused(f"0x{at:05X} is not the expected `bl 0x{tgt:X}`")
    tab = default_map(stock, r)
    cfg = make_cfg(tab, **cfg_args)
    img = bytearray(stock)
    blob = bytearray(ov["bytes"])
    blob[ov["cfgOffset"]:ov["cfgOffset"] + CFG_SIZE] = cfg
    img[cave:cave + len(blob)] = blob
    img[at:at + 4] = encode_bl(at, ov["entry"])
    out = bytes(img)
    rep = check_patched(stock, out, ov, r)
    return out, rep


def check_patched(stock: bytes, img: bytes, ov: dict, r: dict) -> dict:
    """Prove the patched image is the stock image plus the overlay, nothing else."""
    s = check_image(stock, "stock file")
    p = check_image(img, "patched image")
    cave = r["cave"][0]
    at = r["hook"]["at"]
    allowed = set(range(at, at + 4)) | set(range(cave, cave + ov["size"]))
    changed = [i for i in range(len(stock)) if stock[i] != img[i]]
    bad = [i for i in changed if i not in allowed]
    if bad:
        raise Refused(f"byte 0x{bad[0]:05X} changed outside the hook and the cave")
    if img[:0x100] != stock[:0x100]:
        raise Refused("vector table changed")
    if decode_bl(at, img[at:at + 4]) != ov["entry"]:
        raise Refused("hook does not point at the overlay entry")
    code = bytearray(img[cave:cave + ov["size"]])
    check_cfg(bytes(code[:CFG_SIZE]))
    code[:CFG_SIZE] = ov["bytes"][:CFG_SIZE]
    if bytes(code) != ov["bytes"]:
        raise Refused("overlay code in the image differs from the built overlay")
    untouched = len(stock) - len(changed)
    return {"stockSha256": s["sha256"], "patchedSha256": p["sha256"], "checksum16": p["checksum16"],
            "changedBytes": len(changed), "identicalBytes": untouched, "recipe": r["id"]}


# ---- stock image out of the maker's updater (read only, never run) ------------------
def pe_rcdata(exe: bytes, want_id: int = 4000) -> bytes:
    """RT_RCDATA resource `want_id` of a PE file (OpenAula: AULA's updater keeps
    the firmware in RCDATA 4000; HallJoy: the SN34F280_User.hex in the skin ZIP
    is a different, generic image and must NOT be used)."""
    if exe[:2] != b"MZ":
        raise Refused("not a Windows program file")
    pe = struct.unpack_from("<I", exe, 0x3C)[0]
    if exe[pe:pe + 4] != b"PE\0\0":
        raise Refused("not a PE file")
    nsec, = struct.unpack_from("<H", exe, pe + 6)
    opt_size, = struct.unpack_from("<H", exe, pe + 20)
    opt = pe + 24
    magic, = struct.unpack_from("<H", exe, opt)
    dd = opt + (96 if magic == 0x10B else 112)
    rsrc_rva, _ = struct.unpack_from("<II", exe, dd + 2 * 8)
    secs = []
    for i in range(nsec):
        o = opt + opt_size + i * 40
        vsize, va, rsize, raw = struct.unpack_from("<IIII", exe, o + 8)
        secs.append((va, max(vsize, rsize), raw))

    def off(rva):
        for va, sz, raw in secs:
            if va <= rva < va + sz:
                return raw + rva - va
        raise Refused("resource outside the file")

    base = off(rsrc_rva)

    def entries(d):
        n = sum(struct.unpack_from("<HH", exe, d + 12))
        for i in range(n):
            name, ptr = struct.unpack_from("<II", exe, d + 16 + i * 8)
            yield name, ptr

    for tid, tptr in entries(base):
        if tid != 10 or not tptr & 0x80000000:
            continue
        for nid, nptr in entries(base + (tptr & 0x7FFFFFFF)):
            if nid != want_id or not nptr & 0x80000000:
                continue
            for _, lptr in entries(base + (nptr & 0x7FFFFFFF)):
                rva, size = struct.unpack_from("<II", exe, base + lptr)
                o = off(rva)
                return exe[o:o + size]
    raise Refused(f"no firmware resource (RCDATA {want_id}) in this file")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("build")
    p = sub.add_parser("patch")
    p.add_argument("--stock", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--qstop", default="ad,ws", help="pairs like ad,ws ('' = off)")
    p.add_argument("--qstop-ms", type=int, default=40)
    p.add_argument("--multi", default="", help="key:count:gap,... e.g. f:3:20")
    p.add_argument("--bypass", default="esc", help="safety key held at plug-in, or none")
    p.add_argument("--overlay", default=str(OUT_JSON))
    c = sub.add_parser("check")
    c.add_argument("--stock", required=True)
    c.add_argument("--patched", required=True)
    c.add_argument("--overlay", default=str(OUT_JSON))
    e = sub.add_parser("extract")
    e.add_argument("--exe", required=True)
    e.add_argument("--out", required=True)
    a = ap.parse_args()
    try:
        if a.cmd == "build":
            o = build()
            print(f"overlay {o['size']} bytes at 0x{o['base']:05X}, entry 0x{o['entry']:05X}, "
                  f"sha256 {o['sha256'][:16]}... -> {OUT_JSON.relative_to(ROOT)}")
        elif a.cmd == "patch":
            ov = load_overlay(Path(a.overlay))
            stock = Path(a.stock).read_bytes()
            qs = [(x[0], x[1]) for x in a.qstop.split(",") if x]
            mt = [(m.split(":")[0], int(m.split(":")[1]), int(m.split(":")[2])) for m in a.multi.split(",") if m]
            img, rep = patch(stock, ov, {"qstop": qs, "qstop_ms": a.qstop_ms, "multi": mt,
                                         "bypass": None if a.bypass == "none" else a.bypass})
            Path(a.out).write_bytes(img)
            print(json.dumps(rep, indent=1))
        elif a.cmd == "check":
            ov = load_overlay(Path(a.overlay))
            stock, img = Path(a.stock).read_bytes(), Path(a.patched).read_bytes()
            r = find_recipe(stock, ov["recipes"])
            if not r:
                raise Refused("unknown stock file")
            print(json.dumps(check_patched(stock, img, ov, r), indent=1))
        elif a.cmd == "extract":
            fw = pe_rcdata(Path(a.exe).read_bytes())
            info = check_image(fw, "firmware in the updater")
            Path(a.out).write_bytes(fw)
            r = find_recipe(fw)
            print(json.dumps({**info, "recipe": r["id"] if r else None}, indent=1))
    except Refused as ex:
        print(f"refused: {ex}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())

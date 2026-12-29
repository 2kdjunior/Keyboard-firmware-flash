#!/usr/bin/env python3
# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.

"""Build every Soul firmware file the program carries, in one command.

    python3 tools/build_all.py --deps DIR            # build, check, put in place
    python3 tools/build_all.py --deps DIR --check    # changes nothing: are the
                                                     # files in the program what
                                                     # the sources build now?
    python3 tools/build_all.py --deps DIR --only 'soul-at32*'   # build and check
                                                     # these, put nothing in place

The versions are in tools/fwversions.py and nowhere else. After building it
  - checks each file (size, checksums, start address, room left in flash and
    RAM) and stops before touching anything if one is wrong;
  - puts it in app/firmware/ under its name and removes the one it replaces;
  - writes the new names and versions wherever the program, its tests and
    documents use them, and app/at32builds.mjs;
  - writes docs/FIRMWARE-3.0.md: name, version, size, room left, sha256.

The same sources give the same bytes with the same compilers, so running it
twice changes nothing. Builds run side by side, each in build/<keyboard>/.
With ccache installed (apt install ccache) it is several times faster.
"""

from __future__ import annotations

import argparse
import fnmatch
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import time
import zlib
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parent
FW = ROOT / "app" / "firmware"
BUILD = ROOT / "build"
ANY = BUILD / "any"
DOC = ROOT / "docs" / "FIRMWARE-3.0.md"
sys.path.insert(0, str(ROOT / "tools"))
import fwfile  # noqa: E402
import fwversions  # noqa: E402

VER = r"\d+\.\d+(?:\.\d+)?"


@dataclass
class File:
    """One bundled file: its keyboard folder and its name in app/firmware
    ({v} = the version)"""
    kb: str
    name: str
    what: str
    keys: int | None = None  # soul-v1: the build for this many keys
    raw: bool = False        # the image without a wrapper: firmware.bin

    @property
    def build(self) -> str:
        return f"{self.kb}-k{self.keys}" if self.keys else self.kb

    @property
    def version(self) -> str:
        return fwversions.version_of(self.kb)

    @property
    def path(self) -> str:
        return self.name.format(v=self.version)

    @property
    def built(self) -> Path:
        d = BUILD / self.build
        if self.kb in ("mad68he-limited", "soul-v1"):
            return d / f"{self.build}-v{self.version}.bin"
        return d / ("firmware.bin" if self.raw else f"{self.build}.bin")


def keychron_files() -> list[File]:
    out = []
    for t in json.loads((ROOT / "tools" / "keychron_targets.json").read_text())["targets"]:
        brand, model = t["model"].split(" ", 1)
        layout = "" if t["variant"] in ("encoder", "numpad") else "-" + t["variant"].upper()
        out.append(File(t["target"], f"keychron/Soul-Keychron-{model.replace(' ', '-')}{layout}-v{{v}}.bin",
                        f"{brand} {model}{layout.replace('-', ' ')}", raw=True))
    return out


FILES = [
    File("mad68he-limited", "Soul68HE-v{v}.bin", "MAD68 HE Limited"),
    *[File("soul-v1", f"soul-v1/soul-v1-k{n}.bin", f"MadLions V1 boards, {n} keys", keys=n) for n in range(56, 76)],
    File("soul-at32", "soul-at32/Soul-AT32-v{v}.bin", "Any AT32F405, chip's recovery mode", raw=True),
    File("soul-at32-setup", "soul-at32/Soul-AT32-setup-v{v}.bin", "Any AT32F405, recovery mode, with the key finder", raw=True),
    File("soul-at32-ml2", "soul-at32/Soul-AT32-ML2-v{v}.bin", "MadLions V2 updater"),
    File("soul-at32-ml2-setup", "soul-at32/Soul-AT32-ML2-setup-v{v}.bin", "MadLions V2 updater, with the key finder"),
    File("soul-at32-ml2-test", "soul-at32/Soul-AT32-ML2-test-v{v}.bin", "MadLions V2 updater, start-up test"),
    File("soul-at32-ry", "soul-at32/Soul-AT32-RY-v{v}.bin", "RongYuan updater"),
    File("w669-at32", "soul-at32/Soul-AT32-W669-v{v}.bin", "Witmod W669 updater"),
    File("w669-at32-setup", "soul-at32/Soul-AT32-W669-setup-v{v}.bin", "Witmod W669 updater, with the key finder"),
    File("soul-at32-nuphy", "nuphy/Soul-NuPhy-Air75HE-v{v}.bin", "NuPhy Air75 HE"),
    *keychron_files(),
    File("wooting-80he", "wooting/Soul-Wooting-80HE-v{v}.bin", "Wooting 80HE"),
    File("wooting-60he-plus", "wooting/Soul-Wooting-60HEplus-v{v}.bin", "Wooting 60HE+"),
    File("soul-ch32v", "ch32v/Soul-CH32V-v{v}.bin", "WCH CH32V30x, 64 KB RAM"),
    File("soul-ch32v-96k", "ch32v/Soul-CH32V-96K-v{v}.bin", "WCH CH32V30x, 96 KB RAM"),
    File("soul-hpm", "hpm/Soul-HPM-v{v}.bin", "HPMicro HPM5300, chip's own loader"),
    File("soul-hpm-sparklink", "hpm/Soul-HPM-SparkLink-v{v}.bin", "HPMicro HPM5300, SparkLink loader"),
    File("soul-m480", "m480/Soul-M480-v{v}.bin", "Nuvoton M480", raw=True),
    File("soul-n32h", "nations/Soul-N32H-v{v}.bin", "Nations N32H48x"),
]
# app/firmware/any (docs/ANY-CHIP.md): build.py names these itself
MOVABLE = {"at32f405": "soul-any-at32f405", "stm32f405": "soul-any-stm32f405", "stm32f401": "soul-any-stm32f401",
           "gd32f303": "soul-any-gd32f303", "n32g43x": "soul-any-n32g43x"}
MOVABLE |= {f"{chip}-small": f"{kb}-small" for chip, kb in MOVABLE.items()}  # fw/include/soul_small.h
FIXED = ["soul-ch32v", "soul-ch32v-96k", "soul-ch32v-xsyd", "soul-ch32v-mchose", "soul-hpm", "soul-hpm-sparklink",
         "soul-n32h", "soul-m480", "soul-ch58x", "soul-ch58x-hs"]
# In app/firmware but built by another tool
# tools/sonix_overlay.py build, and tools/bundle_instant.py (the version is in its name)
ELSEWHERE = {"sonix/soul-sonix-overlay.json", *(p.relative_to(FW).as_posix() for p in (FW / "soul-instant").glob("*.bin"))}


# --- building -----------------------------------------------------------------

def build(kb: str, keys: int | None, deps: Path, jobs: int, env: dict) -> tuple[str, float, str | None]:
    name = f"{kb}-k{keys}" if keys else kb
    cmd = [sys.executable, str(ROOT / "build.py"), "-k", kb, "--deps", str(deps), "-j", str(jobs)]
    if keys:
        cmd += ["--keys", str(keys)]
    t = time.monotonic()
    r = subprocess.run(cmd, capture_output=True, text=True, env=env, cwd=ROOT)
    text = "\n".join(x for x in (r.stdout + r.stderr).splitlines()
                     if "newlib" not in x and "libc_nano" not in x)  # the linker's notes on nosys
    (BUILD / "logs").mkdir(exist_ok=True)
    (BUILD / "logs" / f"{name}.log").write_text(text + "\n")
    took = time.monotonic() - t
    print(f"  {'built' if not r.returncode else 'FAILED':6} {name} ({took:.0f} s)", flush=True)
    return name, took, None if not r.returncode else "\n".join(text.splitlines()[-15:])


def stack_room(name: str) -> int:
    """Bytes between the variables and the top of the stack"""
    elf = BUILD / name / "firmware.elf"
    nm = "riscv-none-elf-nm" if elf.read_bytes()[18] == 243 else "arm-none-eabi-nm"
    out = subprocess.run([nm, str(elf)], capture_output=True, text=True, check=True).stdout
    at = {p[2]: int(p[0], 16) for line in out.splitlines() if len(p := line.split()) == 3}
    return at.get("_estack", at.get("_stack")) - at.get("_ebss", at.get("__bss_end__"))


def room(name: str) -> dict:
    """Bytes left in flash, from the linker's own table, and in RAM"""
    flash = None
    n = {"B": 1, "KB": 1024, "MB": 1 << 20}
    for m in re.finditer(r"^\s*(\w+):\s+(\d+) (B|KB|MB)\s+(\d+) (B|KB|MB)", (BUILD / "logs" / f"{name}.log").read_text(), re.M):
        if m[1] in ("FLASH", "FLASH_A", "FLASH_B"):
            flash = (flash or 0) + int(m[4]) * n[m[5]] - int(m[2]) * n[m[3]]
    return {"flash_free": flash, "ram_free": stack_room(name)}


# --- checking -----------------------------------------------------------------

def soul_crc(data: bytes) -> int:
    """fw/src/soul_rescue.c soul_image_crc_sw"""
    table = soul_crc.__dict__.setdefault("table", [])
    if not table:
        for i in range(256):
            c = i << 24
            for _ in range(8):
                c = ((c << 1) ^ 0x04C11DB7) & 0xFFFFFFFF if c & 0x80000000 else c << 1
            table.append(c)
    crc = 0xFFFFFFFF
    for (w,) in struct.iter_unpack("<I", data):
        for b in w.to_bytes(4, "big"):
            crc = ((crc << 8) & 0xFFFFFFFF) ^ table[crc >> 24 ^ b]
    return crc


MIN_STACK = 2048  # less than this left in RAM for the stack stops the release (each linker script asks for its own, at least 1 KB)


def need(ok: bool, what: str) -> None:
    if not ok:
        raise ValueError(what)


def check(f: File) -> dict:
    """Raises ValueError when the built file is not what its installer needs.
    build.py has checked the layout against the maker's bootloader already."""
    data = f.built.read_bytes()
    j = json.loads((ROOT / "fw" / "keyboards" / f.build / "keyboard.json").read_text())
    soul = j.get("_soul", {})
    r = room(f.build)
    need(r["flash_free"] is not None, "the linker's table is not in the log")
    need(r["flash_free"] >= 0, "too big for the flash")
    need(r["ram_free"] >= MIN_STACK, f"only {r['ram_free']} bytes of RAM left for the stack")
    side = BUILD / f.build / f"{f.build}.json"
    crc = zlib.crc32(data)
    if soul.get("container"):
        c = soul["container"]
        got = fwfile.parse(data)  # (raises on a wrong checksum)
        fwfile.check_image(got["image"], int(c["app_base"], 16), int(c["max_image"], 16))
        need(got["version"] == f.version, f"the file says version {got['version']}")
        crc = got["checksum"]
    vendor = soul.get("vendor")
    if vendor and vendor["name"] != "any":
        img = data[int(vendor["header_size"], 16):]
        at = img.find(b"SOUL", 0x100, 0x2000)
        need(at > 0, "Soul's header is missing")
        length, crc = struct.unpack_from("<II", img, at + 4)
        need(length <= len(img), "Soul's header says it is longer than the file")
        body = bytearray(img[:length])
        struct.pack_into("<II", body, at + 4, 0, 0)
        need(soul_crc(bytes(body)) == crc, "the checksum in Soul's header is wrong")
    if side.exists():
        info = json.loads(side.read_text())
        need(info["sha256"] == hashlib.sha256(data).hexdigest() and info["size"] == len(data), f"not the file {side.name} tells of")
        if "crc24" in info:
            crc = int(info["crc24"], 16)
    if f.kb.startswith("keychron-"):
        need(len(data) <= 128 * 1024, "code runs into the settings (128 KB)")
    return {"path": f.path, "version": f.version, "what": f.what, "size": len(data), "crc": crc, **r,
            "sha256": hashlib.sha256(data).hexdigest()}


def check_any() -> list[dict]:
    rows = []
    fixed = json.loads((ANY / "fixed.json").read_text())
    for chip, kb in MOVABLE.items():
        data, info = (ANY / f"{chip}.bin").read_bytes(), json.loads((ANY / f"{chip}.json").read_text())
        need(hashlib.sha256(data).hexdigest() == info["sha256"] and len(data) == info["size"], f"any/{chip}: list and file differ")
        need(info["version"] == fwversions.AT32 and len(info["proof"]) >= 2, f"any/{chip}: version or proof missing")
        ram = stack_room(kb)
        need(ram >= MIN_STACK, f"any/{chip}: only {ram} bytes of RAM left")
        rows.append({"path": f"any/{chip}.bin", "version": info["version"], "what": info["name"] + ", any start address",
                     "size": len(data), "flash_free": None, "ram_free": ram, "sha256": info["sha256"]})
    for kb in FIXED:
        data = (ANY / f"{kb}.bin").read_bytes()
        need(fixed[kb]["sha256"] == hashlib.sha256(data).hexdigest(), f"any/{kb}: list and file differ")
        own = BUILD / kb / f"{kb}.bin"
        need(data == (own if own.exists() else BUILD / kb / "firmware.bin").read_bytes(), f"any/{kb}: not the build of {kb}")
        rows.append({"path": f"any/{kb}.bin", "version": fwversions.version_of(kb), "what": f"{fixed[kb]['chip']}, starts at {fixed[kb]['app']}",
                     "size": len(data), **room(kb), "sha256": fixed[kb]["sha256"]})
    return rows


# --- names and versions everywhere else -----------------------------------------

def rule(f: File) -> re.Pattern | None:
    if "{v}" not in f.name:
        return None
    a, b = f.name.rsplit("/", 1)[-1].split("{v}")
    return re.compile(rf"(?<![\w-]){re.escape(a)}(?P<v>\d+(?:\\?\.\d+)+)(?={re.escape(b).replace(chr(92) + '.', r'\\?\.')})")


# Versions written without a file name: (files, pattern, version). The part to
# replace is group v; every one must be found, so a rewording can't leave an
# old version behind unnoticed.
AS, S = fwversions.AT32, fwversions.SOUL
TEXTS = [
    ("app/devices.mjs", rf"FIRMWARE_V1 = \{{\s*version: \"(?P<v>{VER})\"", S),
    ("app/keychron_models.mjs", rf"SOUL_KEYCHRON_VERSION = \"(?P<v>{VER})\"", S),
    ("app/opencase.mjs", rf"SOUL_VERSION = \"(?P<v>{VER})\"", AS),
    ("app/tests/soul_update_ui.cjs", rf"(?:Update to|Reinstall|Install|Finish the update to) Soul AT32 (?P<v>{VER})", AS),
    ("app/tests/soul_update_ui.cjs", rf"\"Soul (?P<v>{VER}) is on\"", AS),
    ("app/tests/w669_ui.cjs", rf"Soul AT32 \(W669\) (?P<v>{VER})", AS),
    ("app/tests/install_ui.cjs", rf"Install Soul 68 HE (?P<v>{VER})", S),
    ("app/tests/install_ui.cjs", rf"Done: firmware (?P<v>{VER})", S),
    ("app/tests/probe_check.mjs", rf"Soul 68 HE (?P<v>{VER}) image", S),
    ("app/tests/features_208_ui.cjs", r"ok\(/(?P<v>2\\\.\d+)/\.test\(await page\.textContent\(\"#devfw\"\)\), \"pretend", S),
    ("app/tests/features_208_ui.cjs", rf"pretend keyboard says firmware (?P<v>{VER})", S),
    ("README.md", rf"mad68he-limited-v(?P<v>{VER})\.bin", S),
    ("app/tests/*autobuild_ui.cjs", rf"Soul-[A-Z0-9][\w-]*-1\d{{3}}-v(?P<v>{VER})\.bin", S),
]
# History stays as it is
SKIP = re.compile(r"(^|/)(CHANGES-|changes-|FIRMWARE-3\.0|at32builds\.mjs|build_all\.py|fwversions\.py)|^upload/|^firmware/|\.sha256$")


def put(text: str, start: int, end: int, version: str) -> str:
    return text[:start] + (version.replace(".", r"\.") if "\\" in text[start:end] else version) + text[end:]


def references() -> dict[Path, str]:
    """Every tracked text file that still has an old name or version, with its
    new text"""
    names = subprocess.run(["git", "-C", str(REPO), "ls-files"], check=True, capture_output=True, text=True).stdout.split("\n")
    rules = [(p, f.version) for f in FILES if (p := rule(f))]
    out: dict[Path, str] = {}
    for n in names:
        if not re.search(r"\.(mjs|cjs|js|html|css|md|py|sh|json|yml|txt|bat)$", n) or SKIP.search(n):
            continue
        p = REPO / n
        if not p.is_file():
            continue
        text = p.read_text(encoding="utf-8", errors="surrogateescape")
        if "Soul" not in text:
            continue
        lines = text.split("\n")
        for i, line in enumerate(lines):
            if "Soul" not in line or "old(\"" in line:  # old("<commit>", ...) in tests reads the history
                continue
            for pat, v in rules:
                m = pat.search(line)
                if not m or m["v"].replace("\\", "") == v:
                    continue
                was = m["v"].replace("\\", "").split(".")
                # Everywhere in that line: version: "x", names, words
                line = re.sub(r"(?<![\d.])" + r"\\?\.".join(was) + r"(?!\d|\\?\.\d)",
                              lambda k, v=v: v.replace(".", r"\.") if "\\" in k[0] else v, line)
            lines[i] = line
        new = "\n".join(lines)
        if new != text:
            out[p] = new
    for where, pat, v in TEXTS:
        found = 0
        for p in ROOT.glob(where):
            text = out.get(p) or p.read_text(encoding="utf-8", errors="surrogateescape")
            new = text
            for m in reversed(list(re.finditer(pat, text))):
                if "old(\"" in text[text.rfind("\n", 0, m.start()) + 1:m.start()]:
                    continue
                found += 1
                new = put(new, m.start("v"), m.end("v"), v)
            if new != text:
                out[p] = new
        if not found:
            sys.exit(f"tools/build_all.py: nothing in {where} matches {pat!r} any more; change TEXTS")
    # docs/ANY-CHIP.md: the sizes in its table
    p = ROOT / "docs" / "ANY-CHIP.md"
    text = out.get(p) or p.read_text()
    new = text
    for chip in MOVABLE:
        if (ANY / f"{chip}.bin").exists():
            size, full = (ANY / f"{chip}.bin").stat().st_size, chip.removesuffix("-small")
            new = re.sub(rf"(`any/{full}` \d+ KB, small )\d+( KB)" if chip != full else rf"(`any/{full}` )\d+( KB)",
                         rf"\g<1>{round(size / 1024)}\g<2>", new)
            # "The small images": | chip | full | small |
            row = {"at32f405": "AT32F402 / F405", "stm32f405": "STM32F405 / F407", "stm32f401": "STM32F401 / F411",
                   "gd32f303": "GD32F303", "n32g43x": "N32G43x"}[full]
            new = re.sub(rf"(\| {row} \| {'[0-9]+ [|] ' if chip != full else ''})\d+", rf"\g<1>{size}", new)
    if new != text:
        out[p] = new
    return out


def document(rows: list[dict]) -> str:
    def tool(name: str) -> str:
        r = subprocess.run([name, "--version"], capture_output=True, text=True)
        return r.stdout.splitlines()[0]
    out = ["# The Soul firmware files in Soul HE 3.0", "",
           "Made by `tools/build_all.py`; don't edit. The versions come from `tools/fwversions.py`.", "",
           "- Soul " + fwversions.SOUL + ": boards whose wiring is built in or read from their stock firmware.",
           "- Soul AT32 " + fwversions.AT32 + ": the key finder learns the wiring. The same version number on every chip"
           + "".join(f", except a build that moved on alone ({k}: {fwversions.version_of(k)})" for k in fwversions.OWN if fwversions.version_of(k) != fwversions.AT32) + ".",
           "- Checksums, start addresses and the room left are checked for each file. That says the file is whole, "
           "not that a keyboard has run it: see `NOT-TESTED.md`.",
           "- \"Free\" is what is left for the program in flash, and in RAM for the stack.", "",
           "Compilers: " + tool("arm-none-eabi-gcc") + "; " + tool("riscv-none-elf-gcc") + ".",
           "The same sources and compilers give the same bytes: `python3 tools/build_all.py --deps DIR --check` compares.", "",
           "| File (in app/firmware) | For | Version | Bytes | Flash free | RAM free | SHA-256 |", "|---|---|---|---|---|---|---|"]
    for r in rows:
        flash = "depends on the keyboard" if r["flash_free"] is None else r["flash_free"]
        out.append(f"| `{r['path']}` | {r['what']} | {r['version']} | {r['size']} | {flash} | {r['ram_free']} | `{r['sha256']}` |")
    return "\n".join(out) + "\n"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--deps", type=Path, default=REPO / "deps", help="the SDK folder (as build.py)")
    ap.add_argument("-p", "--parallel", type=int, default=max(1, (os.cpu_count() or 4)), help="builds at once")
    ap.add_argument("-j", "--jobs", type=int, default=1, help="compilers at once in each build")
    ap.add_argument("--check", action="store_true", help="only say whether the bundled files are up to date")
    ap.add_argument("--only", action="append", default=[], help="only these builds (folder names, * allowed)")
    ap.add_argument("--keep-going", action="store_true", help="build the rest when one fails")
    ap.add_argument("--no-build", action="store_true", help="use what build/ holds from the last run")
    args = ap.parse_args()
    t0 = time.monotonic()
    env = {**os.environ, "SOUL_ANY_DEST": str(ANY)}
    rv = args.deps.resolve() / "rv" / "bin"
    if rv.is_dir():
        os.environ["PATH"] = env["PATH"] = f"{rv}{os.pathsep}{env['PATH']}"
    for t in ("arm-none-eabi-gcc", "riscv-none-elf-gcc"):
        if not shutil.which(t):
            sys.exit(f"{t} is not on the PATH (the RISC-V one may also be in <deps>/rv/bin)")

    # Every build once: the bundled ones, then those only app/firmware/any has
    todo = {f.build: (f.kb, f.keys) for f in FILES}
    todo |= {kb: (kb, None) for kb in [*MOVABLE.values(), *FIXED]}
    if args.only:
        todo = {n: k for n, k in todo.items() if any(fnmatch.fnmatch(n, p) for p in args.only)}
        if not todo:
            sys.exit("no build has that name")
    if not args.no_build:
        if not args.only and ANY.exists():
            shutil.rmtree(ANY)
        BUILD.mkdir(exist_ok=True)
        print(f"{len(todo)} builds, {args.parallel} at once", flush=True)
        # The slow ones (linked at many addresses) first
        order = sorted(todo, key=lambda n: (n not in MOVABLE.values(), n))
        failed = {}
        with ThreadPoolExecutor(args.parallel) as pool:
            for name, _, err in pool.map(lambda n: build(*todo[n], args.deps.resolve(), args.jobs, env)
                                         if args.keep_going or not failed else (n, 0, "not built"), order):
                if err:
                    failed[name] = err
        if failed:
            for name, err in failed.items():
                if err != "not built":
                    print(f"\n--- {name} (build/logs/{name}.log)\n{err}")
            sys.exit(f"\n{len(failed)} builds failed or were left out; nothing was put in place")
        print(f"all built in {time.monotonic() - t0:.0f} s")

    rows, wrong = [], []
    for f in FILES:
        if f.build in todo:
            try:
                rows.append(check(f))
            except (ValueError, OSError, AssertionError) as e:
                wrong.append(f"{f.build}: {e}")
    if not args.only:
        try:
            rows += check_any()
        except (ValueError, OSError, KeyError) as e:
            wrong.append(str(e))
    if wrong:
        sys.exit("WRONG, nothing was put in place:\n  " + "\n  ".join(wrong))
    if args.only:
        for r in rows:
            same = (FW / r["path"]).exists() and (FW / r["path"]).read_bytes() == next(f for f in FILES if f.path == r["path"]).built.read_bytes()
            print(f"  {r['path']}: {r['size']} bytes, flash free {r['flash_free']}, RAM free {r['ram_free']}"
                  f"{', as bundled' if same else ''}")
        print("checked; nothing was put in place (--only)")
        return

    # What app/firmware must hold, and nothing else
    want = {f.path: f.built.read_bytes() for f in FILES}
    want |= {f"any/{p.name}": p.read_bytes() for p in sorted(ANY.iterdir())}
    have = {p.relative_to(FW).as_posix() for p in FW.rglob("*") if p.is_file()} - ELSEWHERE
    changed = [n for n, b in want.items() if not (FW / n).exists() or (FW / n).read_bytes() != b]
    gone = sorted(have - set(want))
    single = f"Soul68HE-v{fwversions.SOUL}"
    copy = REPO / "firmware"  # the MAD68 file on its own, for the maker's web updater
    if args.check:
        text = references()
        stale = [f"{n}: not what the sources build now" for n in changed] + [f"{n}: no longer used" for n in gone]
        stale += [f"{p.relative_to(REPO)}: an old file name or version" for p in text]
        if not DOC.exists() or DOC.read_text() != document(rows):
            stale.append("docs/FIRMWARE-3.0.md: old")
        if not (copy / f"{single}.bin").exists() or (copy / f"{single}.bin").read_bytes() != want[f"{single}.bin"]:
            stale.append(f"firmware/{single}.bin: missing or old")
        print("\n".join(["OUT OF DATE:", *(f"  {x}" for x in stale), "run tools/build_all.py without --check"] if stale
                        else [f"OK: all {len(want)} files are what the sources build now ({time.monotonic() - t0:.0f} s)"]))
        sys.exit(bool(stale))

    for n in gone:
        (FW / n).unlink()
    for n in changed:
        (FW / n).parent.mkdir(parents=True, exist_ok=True)
        (FW / n).write_bytes(want[n])
        (FW / n).chmod(0o644)
    (copy / f"{single}.bin").write_bytes(want[f"{single}.bin"])
    (copy / f"{single}.sha256").write_text(f"{hashlib.sha256(want[f'{single}.bin']).hexdigest()}  {single}.bin\n")
    text = references()
    for p, t in text.items():
        p.write_text(t, encoding="utf-8", errors="surrogateescape")
    DOC.write_text(document(rows))
    subprocess.run([sys.executable, str(ROOT / "tools" / "gen_at32_builds.py")], check=True)
    print(f"{len(changed)} of {len(want)} files changed, {len(gone)} old ones removed, names updated in {len(text)} files, "
          f"docs/FIRMWARE-3.0.md written ({time.monotonic() - t0:.0f} s)")
    tight = sorted((r for r in rows if r["flash_free"] is not None and r["flash_free"] < 2048), key=lambda r: r["flash_free"])
    for r in tight:
        print(f"  tight: {r['path']} has {r['flash_free']} bytes of flash left")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.

"""Build every Keychron / Lemokey HE target and report flash and RAM.
(The files in the program come from tools/build_all.py.)

    python3 tools/build_keychron.py --deps /home/claude/deps [targets...]

Targets come from tools/keychron_targets.json (written by gen_keychron.py).
Each image is copied to build/keychron/<target>.bin (raw, for 0x08000000 via
the ROM DFU), and the table goes to build/keychron/sizes.json and stdout.

RAM is the static RAM (.data + .bss) of the 64 KB F401xC; "stack" is what is
left for the stack (the linker already refuses a build with less than 4 KB).
Flash is the image size; code may use up to 128 KB (sectors 0-4), the
settings take sector 5.
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAM_SIZE = 64 * 1024 - 16
CODE_SIZE = 128 * 1024


def symbol(elf: Path, name: str) -> int:
    out = subprocess.run(["arm-none-eabi-nm", str(elf)], capture_output=True, text=True, check=True).stdout
    for line in out.splitlines():
        parts = line.split()
        if len(parts) == 3 and parts[2] == name:
            return int(parts[0], 16)
    raise KeyError(name)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--deps", type=Path, default=ROOT.parent / "deps")
    ap.add_argument("targets", nargs="*")
    args = ap.parse_args()
    manifest = json.loads((ROOT / "tools" / "keychron_targets.json").read_text())
    targets = manifest["targets"]
    if args.targets:
        targets = [t for t in targets if t["target"] in args.targets]
    out = ROOT / "build" / "keychron"
    out.mkdir(parents=True, exist_ok=True)
    rows = []
    failed = []
    for t in targets:
        kb = t["target"]
        r = subprocess.run([sys.executable, str(ROOT / "build.py"), "-k", kb, "--deps", str(args.deps)],
                           capture_output=True, text=True)
        if r.returncode:
            failed.append(kb)
            print(f"FAIL {kb}\n{r.stdout[-2000:]}{r.stderr[-2000:]}")
            continue
        elf = ROOT / "build" / kb / "firmware.elf"
        img = (ROOT / "build" / kb / "firmware.bin").read_bytes()
        ram = symbol(elf, "_ebss") - 0x20000000
        shutil.copy(ROOT / "build" / kb / "firmware.bin", out / f"{kb}.bin")
        rows.append({**t, "image": f"{kb}.bin", "flash": len(img), "ram": ram, "stack": RAM_SIZE - ram})
        print(f"{kb:34} keys {t['keys']:3}  flash {len(img):6} B ({len(img) * 100 / CODE_SIZE:4.1f} %)  "
              f"RAM {ram:6} B  free for stack {RAM_SIZE - ram:6} B")
    (out / "sizes.json").write_text(json.dumps({"commit": manifest["commit"], "builds": rows}, indent=2) + "\n")
    print(f"{len(rows)} built, {len(failed)} failed -> {out}")
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()

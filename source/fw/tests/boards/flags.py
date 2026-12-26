"""The defines scripts/make.py gives a keyboard, as a C header for a PC build.

usage: python flags.py ROOT KEYBOARD [KEYS] > config.h
"""
import json
import os
import re
import sys
from pathlib import Path

root, kb = Path(sys.argv[1]).resolve(), sys.argv[2]
sys.path.insert(0, str(root))
import build  # noqa: E402

os.chdir(build.FW)
sys.path.insert(0, str(build.FW / "scripts"))
env = build.FakeEnv(kb)
stdout, sys.stdout = sys.stdout, sys.stderr
for s in ("validate.py", "make.py", "metadata.py"):
    build.run_helper(s, env)
sys.stdout = stdout
flags = [build.unquote(f) for f in env.build_flags]
kb_json = json.loads((build.FW / "keyboards" / kb / "keyboard.json").read_text())
flags += [f"-D{n}={v}" for n, v in kb_json.get("_soul", {}).get("defines", {}).items()]
print("#pragma once")
seen = set()
for f in flags:
    m = re.match(r"^-D([A-Za-z_]\w*)(?:=(.*))?$", f, re.S)
    if m and m.group(1) not in seen:
        seen.add(m.group(1))
        print(f"#define {m.group(1)} {m.group(2) if m.group(2) is not None else 1}")
if "F_CPU" not in seen:
    print(f"#define F_CPU {kb_json['hardware'].get('sysclk', 168000000)}L")

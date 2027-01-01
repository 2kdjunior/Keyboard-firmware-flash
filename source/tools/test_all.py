#!/usr/bin/env python3
"""Run every check in this repository with one command.

    python3 tools/test_all.py                 # everything but the group "slow"
    python3 tools/test_all.py --quick         # no firmware builds, no emulator: a few minutes
    python3 tools/test_all.py --all           # everything, "slow" too
    python3 tools/test_all.py --group page,app
    python3 tools/test_all.py --only sonix    # names that contain this (or match it as a regex)
    python3 tools/test_all.py --failed        # what failed last time
    python3 tools/test_all.py --list          # say what would run

Groups
  app      app/tests/*_check.mjs, the program's own code in Node
  page     app/tests/*_ui.cjs, the pages in Chromium with pretend keyboards
  desktop  desktop/tests, the Windows program's parts (three need Electron)
  core     core/, the press logic in C, and tools/tests in Python
  host     fw/**/tests in C, the firmware's own files on the PC
  build    build.py for every keyboard a test below needs
  emu      the built firmware in an emulator (Unicorn)
  slow     emulator checks of a minute or more, and the 34 other Keychron builds

A new test is found by its name, so nothing has to be added here unless it
needs arguments (ARGS, NEEDS, SLOW below). Tests that need a build run in a
copy of the source (build/test-all/tree), and every build has a copy of its
own, so neither the checkout nor the files in app/firmware change.

What a test may need, else it is skipped and says why:
  --deps DIR    the SDKs for build.py (default ../deps, $DEPS, /home/claude/deps)
  --stock FILE  the MAD68 HE Limited stock file ($STOCK_105C); only ever read
  ELECTRON      an Electron 45 binary (else desktop/node_modules, DEPS/electron)
  UNICORN214    a folder with Python's unicorn 2.1.4, for Soul Instant's whole board
A test that is skipped is never counted as passed. Exit code 1 = one failed.
With --quick, a skip is a failure, except a test that needs the MAD68 HE
Limited stock file: that file is not in this repository, and putting it in CI
is a separate decision.
"""
from __future__ import annotations

import argparse
import fcntl
import functools
import hashlib
import http.server
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "build" / "test-all"
TREE = WORK / "tree"
KEYBOARDS = ROOT / "fw" / "keyboards"
STOCK_DEFAULT = Path("/mnt/project-files/madlions-68he/stock-backup/MAD68HE-Limited-105C-stock-v1.01.bin")
GROUPS = ["app", "page", "desktop", "core", "host", "build", "emu", "slow"]

# --- What the names alone don't say ------------------------------------

# Test files that are parts of others, benches, or need files nobody has here
NOT_TESTS = {
    "fw/keyboards/mad60he/tests/check_boot_emu.py": "needs mad60boot, another project's bootloader",
    "fw/keyboards/mad60he/tests/check_migration_emu.py": "needs a build from before settings v1.13",
    "desktop/tests/record_mock.js": "part of record_electron_check.js",
}
# {fake}, {rows}: the made-up MadLions keyboards; {stock}: the 105C stock file;
# {soul68}: the Soul file in app/firmware; {b:NAME}: a build's folder
ARGS = {
    "xz_check": ["{stock}"],
    "brands_check": ["{stock}"],
    "chipid_check": ["{stock}"],
    "flasher_check": ["{soul68}", "{stock}"],
    "autobuild_ui": ["{fake}", "{rows}", "{stock}"],
    "atk_autobuild_ui": ["{fake}", "{stock}"],
    "two_boards_ui": ["{fake}"],
    "soul_update_ui": ["{fake}"],
    "casefree_check": ["{b:soul-at32-ml2}/soul-at32-ml2.bin", "{b:soul-at32-ry}/soul-at32-ry.bin"],
}
# Checks that also read a build. "also": they pass without it (and say so),
# so they run once in their group and once more, in "emu", with the build.
NEEDS = {
    "casefree_check": ["soul-at32", "soul-at32-ml2", "soul-at32-ml2-setup", "soul-at32-ry"],
    "at32_keyprint_ui": ["soul-at32-ry"],
}
ALSO = {
    "bytech_check": ["soul-bytech"], "hpmisp_check": ["soul-hpm"], "mchose_check": ["soul-n32g"],
    "nations_check": ["soul-n32h"], "nuvoton_check": ["soul-m480"], "ry6602_check": ["soul-ch58x"],
    "w669_check": ["w669-at32", "w669-at32-setup"], "wooting60_check": ["wooting-60he-plus"], "wooting80_check": ["wooting-80he"],
    "sparklink_check": ["soul-hpm-sparklink"],
}
# One file, several runs: name -> [(suffix, environment)]
RUNS = {
    "casefree_ui": [("", {"ONLY": "A-H"}), ("twofiles", {"ONLY": "I"})],
    "soul_update_ui": [("", {"ONLY": "A,B,C,D,E,F,G,H,I,J,K"}), ("twofiles", {"ONLY": "L,M,N,O"})],
    "at32_wire_ui": [(b, {"BOARD": b}) for b in ("keychron", "rypower", "rydrive", "rydriveadc", "ryrows")],
    "at32_lights_ui": [("bridge", {}), ("js", {"MOCK": "js"})],
}
# Emulator checks: file -> [(build, arguments, what its name ends in)]; the
# rest get their own folder's build and its firmware.elf
E = "{b:%s}/firmware.elf"
EMU = {
    "soul-at32/tests/check_vendor_emu.py": [(k, [E % k]) for k in ("soul-at32-ml2", "soul-at32-ml2-setup", "soul-at32-ry")],
    "soul-at32/tests/kp_emu.py": [("soul-at32-ry", [E % "soul-at32-ry"])],
    "soul-at32/tests/chain_emu.py": [("soul-at32-ml2", [E % "soul-at32-ml2"]),
                                     ("soul-at32", [E % "soul-at32", "--only", "faults,timing,live,behind"], "_plain")],
    "soul-at32/tests/chain_wiring_emu.py": [("soul-at32-ry", [E % "soul-at32-ry"]),
                                            ("soul-at32-ry", [E % "soul-at32-ry", "--early"], "_early"),
                                            ("soul-at32-ry", [E % "soul-at32-ry", "--learn", "--boards", "shift,direct"], "_learn")],
    "soul-at32/tests/lanes_emu.py": [("soul-at32-ml2", [E % "soul-at32-ml2"])],
    # Rapid Trigger + (4.0). _scan: a key read once a scan only ("Always reading" off)
    "soul-at32/tests/check_40_rtplus_emu.py": [("soul-at32-ry", [E % "soul-at32-ry"]),
                                               ("soul-at32-ry", [E % "soul-at32-ry", "dt=1200"], "_scan")],
    "soul-at32/tests/usb_chain_emu.py": [("soul-at32-ml2", [E % "soul-at32-ml2", "--check"]),
                                         ("soul-at32-ml2", [E % "soul-at32-ml2", "hold=1", "--check"], "_held"),
                                         ("soul-at32-ry", [E % "soul-at32-ry", "--check"]),
                                         ("w669-at32", [E % "w669-at32", "--check"])],
    "w669-at32/tests/check_w669_emu.py": [(k, [E % k]) for k in ("w669-at32", "w669-at32-setup")],
    "mad68he-limited/tests/check_31_live_emu.py": [("mad68he-limited", [E % "mad68he-limited", "--short"]),
                                                   ("mad68he-limited", [E % "mad68he-limited"], "_long")],
    "soul-ch32v/tests/check_ch32v_emu.py": [(k, ["{b:%s}" % k]) for k in
                                            ("soul-ch32v", "soul-ch32v-96k", "soul-ch32v-xsyd", "soul-ch32v-mchose")],
    "soul-ch32v/tests/check_ch32v_image.py": [(k, ["{b:%s}/%s.bin" % (k, k)]) for k in
                                              ("soul-ch32v", "soul-ch32v-96k", "soul-ch32v-xsyd", "soul-ch32v-mchose")],
    "soul-ch32v/tests/check_ch32v_chain_emu.py": [("soul-ch32v", ["{b:soul-ch32v}"]),
                                                  ("soul-ch32v", ["{b:soul-ch32v}", "live=mux,counter"], "_live"),
                                                  ("soul-ch32v", ["{b:soul-ch32v}", "reset=1"], "_reset")],
    "soul-n32h/tests/check_n32h_emu.py": [("soul-n32h", ["{b:soul-n32h}"])],
    "soul-n32h/tests/check_n32h_chain_emu.py": [("soul-n32h", ["{b:soul-n32h}"])],
    "soul-n32h/tests/check_n32h_turbo_emu.py": [("soul-n32h", ["{b:soul-n32h}"])],
    "soul-ch58x/tests/check_ch58x_emu.py": [("soul-ch58x", ["{b:soul-ch58x}"])],
    "soul-ch58x/tests/check_ch58x_walk_emu.py": [("soul-ch58x", ["{b:soul-ch58x}", "boards=mux,wire"]),
                                                 ("soul-ch58x-hs", ["{b:soul-ch58x-hs}", "boards=wire"])],
    "soul-ch58x-hs/tests/check_ch58x_hs_emu.py": [("soul-ch58x-hs", ["{b:soul-ch58x-hs}"])],
    "wooting-60he-plus/tests/check_60heplus_emu.py": [("wooting-60he-plus", ["{b:wooting-60he-plus}"])],
    "wooting-80he/tests/check_80he_emu.py": [("wooting-80he", ["{b:wooting-80he}"])],
    "soul-v1/tests/check_autobuild_emu.py": [],      # made up below: needs autobuild_prep.mjs first
}
EMU_FILES = ("check_*.py", "kp_emu.py", "chain_emu.py", "chain_wiring_emu.py", "lanes_emu.py",
             "usb_chain_emu.py")
# fw/tests/boards/run.sh: build, a scan in us, keys, columns (docs/SPEED-3.0-other-chips.md)
BOARDS = [("mad68he-limited", 296, 68, 15), ("keychron-q1he-ansi", 444, 81, 16), ("soul-hpm", 215, 64, 8),
          ("soul-ch32v", 252, 64, 8), ("wooting-80he", 218, 84, 14), ("wooting-60he-plus", 310, 61, 14)]
KEYCHRON_ONE = "keychron-q1he-ansi"
# Rapid Trigger + on the compiled image, in the chip's own emulator (fw/tests/rtp/check_rtp_emu.py BUILD):
# a finger taps for 50 s of keyboard (20 s until 4.1, whose floors that give too little take the rest:
# two and a half times as long as then; 8 to 21 minutes on the four quickest, soul-ch32v, keychron-q1he-ansi,
# soul-any-gd32f303-small and soul-hpm). (mad68he-limited and the soul-at32
# boards have tests of their own; soul-any-at32f405: no emulator runs its scan, commands only.
# Not here: soul-any-n32g43x and soul-any-at32f405-small, which have no room for it ("SOUL_RTP": 0 in
# their keyboard.json, INFO [30] = 0))
RTP = ("soul-any-at32f405", "soul-any-stm32f405", "soul-any-stm32f401", "soul-any-gd32f303",
       "soul-any-stm32f405-small", "soul-any-stm32f401-small", "soul-any-gd32f303-small",
       "soul-any-n32g43x-small", KEYCHRON_ONE, "soul-at32-nuphy", "soul-ch32v", "soul-ch32v-96k", "soul-ch58x",
       "soul-hpm", "soul-m480", "soul-n32h", "wooting-80he", "wooting-60he-plus")
# sa_guard.py: round 9's delays and touches that were not meant, with limits.
# (arguments, in --quick too)
GUARDS = [("delay ml2", True), ("delay x68l", False), ("delay mad68", False), ("delay " + KEYCHRON_ONE, False),
          ("brush", False), ("brush x68l", True), ("brush mad68", False), ("off ml2", False), ("off mad68", True), ("two x68l", False), ("two mad68", False), ("slow x68l", True), ("slow mad68", False), ("slow ml2", False), ("slow " + KEYCHRON_ONE, False), ("noise mad68", False), ("noise " + KEYCHRON_ONE, False),
          ("fuzz ml2", False), ("fuzz x68l", False), ("fuzz mad68", False), ("fuzz " + KEYCHRON_ONE, False),
          ("live mad68", False), ("live " + KEYCHRON_ONE, False),
          ("trust ml2", False), ("trust x68l", False), ("trust mad68", True), ("sure ml2", False), ("sure x68l", False), ("sure mad68", False)]
# Names (whole, or their start) that go in the group "slow"
SLOW: tuple[str, ...] = ("host/sa_holds", "host/sa_live", "host/sa_learn", "host/sa_shift", "soul-at32-ml2/chain", "soul-at32/chain", "soul-at32-ry/chain_wiring",
                         "soul-ch32v/ch32v_chain", "mad68he-limited/31_live_long")
# Page tests in --quick: the first screen, the layout, an install, the wizard
QUICK_PAGES: tuple[str, ...] = ("layout_300_ui", "friendly_ui", "addkb_ui", "record_ui", "brands_ui")
SLOW_QUICK: tuple[str, ...] = ()                       # left out of --quick only


@dataclass
class Test:
    name: str
    group: str
    cmd: list[str]
    file: str = ""
    env: dict = field(default_factory=dict)
    builds: list[str] = field(default_factory=list)
    needs: list[str] = field(default_factory=list)     # stock, fake, electron, gcc:..., py:..., port, ownport, playwright
    tree: bool = False                                  # runs in the copy, with the builds
    lock: str = ""                                      # one at a time
    timeout: int = 240
    quick: bool = False
    # result
    state: str = ""                                     # ok, FAIL, skip
    why: str = ""
    secs: float = 0.0
    log: str = ""


def sh(cmd, **kw):
    return subprocess.run(cmd, capture_output=True, text=True, **kw)


def rel(p: Path) -> str:
    return p.relative_to(ROOT).as_posix()


def stock_skip(why: str) -> bool:
    """The stock file is not in the repository. CI has no copy of it."""
    return why.startswith("no stock file")


_CORE_CFLAGS = None


def core_cflags() -> str:
    """Warnings the core tests use. Sanitizers when this compiler can link them."""
    global _CORE_CFLAGS
    if _CORE_CFLAGS is None:
        flags = "-std=c11 -O2 -Wall -Wextra -Werror -Wconversion -g"
        probe = subprocess.run(["cc", "-fsanitize=address,undefined", "-x", "c", "-", "-o", "/dev/null"],
                               input="int main(void){return 0;}", capture_output=True, text=True)
        if probe.returncode == 0:
            flags += " -fsanitize=address,undefined"
        _CORE_CFLAGS = flags
    return _CORE_CFLAGS


def ubsan_flag() -> str:
    """Empty when this compiler cannot link UndefinedBehaviorSanitizer."""
    probe = subprocess.run(["cc", "-fsanitize=undefined", "-x", "c", "-", "-o", "/dev/null"],
                           input="int main(void){return 0;}", capture_output=True, text=True)
    return "-fsanitize=undefined" if probe.returncode == 0 else ""


# --- Finding the tests ---------------------------------------------------

def find_tests() -> list[Test]:
    tests: list[Test] = []

    def add(t: Test):
        if any(t.name == s or t.name.startswith(s) for s in SLOW):
            t.group, t.timeout = "slow", max(t.timeout, 1500)
        tests.append(t)

    def wants(args: list[str]) -> list[str]:
        s = " ".join(args)
        return [k for k, m in (("stock", "{stock}"), ("fake", "{fake}"), ("fake", "{rows}")) if m in s]

    for f in sorted((ROOT / "app/tests").glob("*_check.mjs")):
        n = f.stem
        args, builds = ARGS.get(n, []), NEEDS.get(n, [])
        # The stock file adds checks to these; flasher_check can't do without
        soft = n != "flasher_check"
        add(Test(n, "emu" if builds else "app", ["node", rel(f), *args], rel(f), builds=builds, tree=bool(builds),
                 needs=(["stock?"] if soft else ["stock"]) if "{stock}" in args else [], quick=not builds))
        if n in ALSO:
            env = {"SPARKLINK_SOUL": "{b:soul-hpm-sparklink}/soul-hpm-sparklink.bin"} if n == "sparklink_check" else {}
            add(Test(n + "+build", "emu", ["node", rel(f)], rel(f), env=env, builds=ALSO[n], tree=True))
    add(Test("protocol_vs_firmware", "emu", ["node", "app/tests/protocol_vs_firmware.mjs", E % "mad68he-limited"],
             "app/tests/protocol_vs_firmware.mjs", builds=["mad68he-limited"], needs=["py:unicorn"], tree=True))
    add(Test("n32h_stub_check", "app", ["python3", "app/tests/n32h_stub_check.py"], "app/tests/n32h_stub_check.py",
             needs=["py:unicorn"], quick=True))

    for f in sorted((ROOT / "app/tests").glob("*_ui.cjs")):
        n = f.stem
        args, builds = ARGS.get(n, []), NEEDS.get(n, [])
        own = "PORT" in f.read_text() and re.search(r"\.listen\((process\.env\.)?PORT", f.read_text())
        for suffix, env in RUNS.get(n, [("", {})]):
            env = dict(env)
            if builds:
                env["ELF"] = E % builds[0]
            add(Test(n + (":" + suffix if suffix else ""), "page", ["node", rel(f), *args], rel(f), env=env, builds=builds,
                     needs=["playwright", "ownport" if own else "port", *wants(args)]
                     + (["git"] if n == "soul_update_ui" else []) + (["stock"] if n == "install_ui" else [])
                     + (["py:unicorn"] if builds else []), quick=n in QUICK_PAGES, timeout=600))

    for f in sorted([*(ROOT / "desktop/tests").glob("*_check.js"), *(ROOT / "desktop/tests").glob("*_check.mjs")]):
        n, r, src = "desktop/" + f.stem, rel(f), f.read_text()
        if n == "desktop/web_files_check":
            add(Test(n, "desktop", ["sh", "desktop/build-web.sh"], r, tree=True, quick=True))
        elif re.search(r'require\("electron"\)', src):       # runs inside Electron
            web = "build-web.sh" in src                      # loads the staged pages: stage them first
            run = f"xvfb-run -a {{electron}} --no-sandbox {r}"
            add(Test(n, "desktop", ["sh", "-c", f"sh desktop/build-web.sh >/dev/null && exec {run}"] if web else run.split(), r,
                     env={"SOULHE_CATCHER_TEST": "1"}, needs=["electron", "bin:xvfb-run"], tree=True, lock="web" if web else ""))
        elif "process.env.ELECTRON" in src:                  # starts Electron with the pages in web/
            add(Test(n, "desktop", ["sh", "-c", f"sh desktop/build-web.sh >/dev/null && exec xvfb-run -a node {r}"], r,
                     needs=["electron", "playwright", "bin:xvfb-run"], tree=True, lock="web"))
        else:
            add(Test(n, "desktop", ["node", r], r, quick=True))
    for t in tests:
        if t.name == "desktop/web_files_check":
            t.lock = "web"

    # core/ and tools/
    out = "{tmp}/"
    add(Test("core/test", "core", ["sh", "-c", f'cc $CFLAGS -o "$TMPDIR/t" core/soul_core.c core/test_soul.c -lm && "$TMPDIR/t"'],
             "core/test_soul.c", env={"CFLAGS": "{core_cflags}"}, quick=True))
    add(Test("core/test-window", "core", ["make", "-C", "core", "test-window", f"WINDOW_TMP={out}w", "CFLAGS={core_cflags}"], "core/test_speed_window.c", quick=True))
    add(Test("core/test-filter2", "core", ["make", "-C", "core", "test-filter2", f"ACC_TMP={out}a", "CFLAGS={core_cflags}"], "core/test_matrix_filter2.c", quick=True))
    add(Test("core/test-travel", "core", ["make", "-C", "core", "test-travel", f"TRAVEL_TMP={out}t"], "core/test_travel.c", quick=True))
    known = {"core/test_soul.c", "core/test_speed_window.c", "core/test_matrix_filter2.c", "core/test_travel.c"}
    for f in sorted((ROOT / "core").glob("test_*.c")):       # a new one: built on its own, with the core
        if rel(f) not in known:
            add(Test("core/" + f.stem, "core", ["sh", "-c", f'cc $CFLAGS -Icore -Ifw/include -o "$TMPDIR/t" {rel(f)} core/soul_core.c core/soul_rtp.c -lm && "$TMPDIR/t"'],
                     rel(f), env={"CFLAGS": "{core_cflags}"}, quick=True))
    for f in sorted((ROOT / "tools/tests").glob("test_*.py")):
        add(Test("tools/" + f.stem, "core", ["python3", rel(f)], rel(f), needs=["py:unicorn"] if "unicorn" in f.read_text() else [], quick=True))

    # C tests of the firmware's own files on the PC
    T = "fw/keyboards/soul-at32/tests"
    sa = " ".join(f"fw/src/{x}.c" for x in ("soul_at32", "soul_rescue", "soul_wiring", "soul_finder"))
    cc = 'cc -O1 -g -DSA_HOST_TEST -Ifw/include -I%s %s %s -o "$TMPDIR/t" && "$TMPDIR/t"'
    add(Test("host/sa_host_test", "host", ["sh", "-c", cc % (T, sa, f"{T}/sa_host_test.c {T}/sa_fake_board.c")], f"{T}/sa_host_test.c", quick=True))
    add(Test("host/sa_universal_test", "host", ["sh", "-c", cc % (T, sa, f"{T}/sa_universal_board.c {T}/sa_universal_test.c")], f"{T}/sa_universal_test.c", quick=True))
    B = "fw/keyboards/soul-bytech/tests/by_host_test.c"
    add(Test("host/by_host_test", "host", ["sh", "-c", f'cc -std=c11 -Wall -Wextra -Werror -DSOUL_BY_HOST_TEST -Ifw/include fw/src/soul_bytech.c {B} -o "$TMPDIR/t" && "$TMPDIR/t"'], B, quick=True))
    for f in sorted([*(ROOT / "fw/tests").glob("*/run.sh"), *KEYBOARDS.glob("*/tests/*_run.sh")]):
        n = "host/" + (f.parent.name if f.name == "run.sh" else f.stem.removesuffix("_run"))
        if n == "host/boards":
            for kb, us, keys, cols in BOARDS:
                add(Test(f"{n}:{kb}", "host", ["sh", rel(f), kb, str(us), str(keys), str(cols)], rel(f), env={"OUT": out + "o"},
                         tree=True, lock="metadata"))      # flags.py writes fw/include/metadata.h
            continue
        # (EXACT: without it the quiet key test shows, but never fails)
        more = {"EXACT": "1"} if n == "host/sa_quiet" else {}
        add(Test(n, "host", ["bash", rel(f)], rel(f), env={"OUT": out + "o", "DEPS": "{deps}", **more},
                 needs=["tinyusb"] if "TINYUSB" in f.read_text() else [], quick=True))

    for args, quick in GUARDS:
        # (flags.py writes fw/include/metadata.h for the boards that are not Soul AT32)
        own = args.split()[-1] in ("mad68", KEYCHRON_ONE)
        add(Test("host/guard " + args, "host", ["python3", f"{T}/sa_guard.py", *args.split()], f"{T}/sa_guard.py",
                 env={"OUT": out + "o"}, tree=own, lock="metadata" if own else "", quick=quick))

    # Every edge while every sensor moves at once: all the settings and shifts
    # (host/sa_edges is the quick set of it)
    for w in ("x68", "ml2"):
        add(Test(f"host/edges full {w}", "slow", ["sh", f"{T}/sa_edges_run.sh", "full"], f"{T}/sa_edges_run.sh",
                 env={"OUT": out + "o", "WIRING": w}, timeout=7200))

    # Hands or a book on the keys, lights that breathe: no key may stay held. A
    # few seeds here, more in slow (seed 2 alone, in host/sa_shift, showed none)
    for w, few in (("x68", "8"), ("ml2", "3")):
        for name, group, to, limit in ((f"host/hands {w}", "host", few, 240), (f"host/hands full {w}", "slow", "24", 1800)):
            add(Test(name, group, ["sh", f"{T}/sa_shift_run.sh", "hands", "1", to], f"{T}/sa_shift_run.sh",
                     env={"OUT": out + "o", "WIRING": w}, timeout=limit, quick=group == "host"))

    # Soul Instant 68: the frames, the loader's debug wires, the readers' program
    # in their chip, the talker's in its own, and all of it together
    I = "fw/keyboards/soul-instant/tests"
    add(Test("host/instant_core", "host", ["sh", "-c", f'cc -O2 -Wall -Wextra -Werror {ubsan_flag()} -Ifw/include {I}/core_test.c -o "$TMPDIR/t" && "$TMPDIR/t" {I}/../keys.csv'],
             f"{I}/core_test.c", quick=True))
    add(Test("host/instant_loader", "slow", ["make", "-C", "instant/loader/test", "test"], "instant/loader/test/test_loader.c", tree=True, timeout=1500))
    add(Test("instant/reader", "slow", ["make", "-C", "instant/reader", "build/reader.elf", "test"], "instant/reader/tests/test_chip.py",
             needs=["gcc", "py:unicorn"], tree=True, lock="instant", timeout=1500))
    add(Test("soul-instant/instant", "slow", ["python3", f"{I}/instant_emu.py", E % "soul-instant", "--quick"], f"{I}/instant_emu.py",
             builds=["soul-instant"], needs=["py:unicorn"], tree=True, timeout=3000))
    add(Test("soul-instant/whole_board", "slow", ["sh", "-c", 'make -C instant/reader build/reader.elf && exec python3 instant/tests/whole_board.py "$0" --quick',
                                                  E % "soul-instant"], "instant/tests/whole_board.py",
             builds=["soul-instant"], needs=["gcc", "unicorn214"], env={"PYTHONPATH": os.environ.get("UNICORN214", "")}, tree=True,
             lock="instant", timeout=3600))

    # The firmware in the emulator
    for f in sorted({p for g in EMU_FILES for p in KEYBOARDS.glob("*/tests/" + g)}):
        r, kb = rel(f), f.parents[1].name
        if r in NOT_TESTS:
            continue
        runs = EMU.get(r.removeprefix("fw/keyboards/"))
        if runs is None:
            runs = [(kb, [E % kb])]
        base = f.stem.removeprefix("check_").removesuffix("_emu")
        for build, args, *end in runs:
            more = end[0] if end else ""
            add(Test(f"{build}/{base}{more}", "emu", ["python3", r, *args], r, builds=[build], needs=["py:unicorn"], tree=True, timeout=600))
    add(Test("soul-v1/autobuild", "emu", ["sh", "-c",
             'node app/tests/autobuild_prep.mjs "$TMPDIR/cases" build "$0" "$1" && python3 fw/keyboards/soul-v1/tests/check_autobuild_emu.py "$TMPDIR/cases"',
             "{stock}", "{fake}"], "fw/keyboards/soul-v1/tests/check_autobuild_emu.py", builds=["soul-v1-k66", "soul-v1-k68"],
             needs=["py:unicorn", "stock", "fake"], tree=True, timeout=600))
    # The movable images' scan that runs by itself, with always reading
    for chip in ("stm32f405", "stm32f401", "gd32f303", "n32g43x"):
        for wires in ("mux", "power"):
            add(Test(f"soul-any-{chip}/chain_{wires}", "emu" if wires == "mux" else "slow",
                     ["python3", "fw/scripts/any_chain_emu.py", chip, "boards=" + wires], "fw/scripts/any_chain_emu.py",
                     builds=["soul-any-" + chip], needs=["py:unicorn"], tree=True, timeout=900))
        if chip in ("gd32f303", "n32g43x"): # (the small STM32F4 images have no room for it)
            add(Test(f"soul-any-{chip}-small/chain", "slow",
                     ["python3", "fw/scripts/any_chain_emu.py", chip, "--small", "boards=mux,power", "live=0"],
                     "fw/scripts/any_chain_emu.py", builds=[f"soul-any-{chip}-small"], needs=["py:unicorn"], tree=True, timeout=900))
    for kb in sorted(p.name for p in KEYBOARDS.glob("keychron-*")):
        for f in ("check_keychron_emu", "check_keychron_quick_emu"):
            if f == "check_keychron_quick_emu" and kb != KEYCHRON_ONE:
                continue
            t = Test(f"{kb}/{'quick' if 'quick' in f else 'scan'}", "emu" if kb == KEYCHRON_ONE else "slow",
                     ["python3", f"tools/{f}.py", E % kb], f"tools/{f}.py", builds=[kb], needs=["py:unicorn"], tree=True, timeout=600)
            add(t)
    for kb in RTP:
        add(Test(f"{kb}/rtp", "slow", ["python3", "fw/tests/rtp/check_rtp_emu.py", kb], "fw/tests/rtp/check_rtp_emu.py",
                 builds=[kb], needs=["py:unicorn"], tree=True, timeout=18000))
    # (Soul V1: its emulator has no clock, so the commands only; its images need a board's block first)
    add(Test("soul-v1/rtp", "emu", ["sh", "-c",
             'node app/tests/autobuild_prep.mjs "$TMPDIR/cases" build "$0" "$1" && '
             'python3 fw/tests/rtp/check_rtp_emu.py soul-v1-k68 cases="$TMPDIR/cases" && '
             'python3 fw/tests/rtp/check_rtp_emu.py soul-v1-k66 cases="$TMPDIR/cases"',
             "{stock}", "{fake}"], "fw/tests/rtp/check_rtp_emu.py", builds=["soul-v1-k66", "soul-v1-k68"],
             needs=["py:unicorn", "stock", "fake"], tree=True, timeout=600))

    # Every build a test needs, as a test of its own (and boards nobody tests)
    used = {b for t in tests for b in t.builds}
    slow_only = used - {b for t in tests if t.group != "slow" for b in t.builds}
    others = {p.name for p in KEYBOARDS.iterdir() if (p / "keyboard.json").exists()} - {"test-f401", "soul-v1"}
    others = {k for k in others if "generated_from" not in (KEYBOARDS / k / "keyboard.json").read_text()}
    for b in sorted(used | others):
        t = Test("build/" + b, "slow" if b in slow_only or b not in used else "build", [], f"fw/keyboards/{b.split('-k6')[0] if b.startswith('soul-v1') else b}/keyboard.json",
                 needs=["deps", "gcc"], timeout=400)
        tests.append(t)
    seen = set()
    for t in tests:
        assert t.name not in seen, f"two tests called {t.name}"
        seen.add(t.name)
        if t.group == "slow" or any(t.name == s for s in SLOW_QUICK):
            t.quick = False
    return tests


# --- Copies of the source ------------------------------------------------

SKIP_DIRS = {"node_modules", "build", "web", "dist", "dist-linux", "__pycache__", "docs", "research"}


def mirror(src: Path, dst: Path, parts: list[str]) -> None:
    """dst/<part> becomes the same as src/<part>; files that are equal by size
    and time stay, others are copied or removed"""
    for part in parts:
        want: dict[str, Path] = {}
        top = src / part
        if top.is_file():
            want[part] = top
        for d, dirs, files in os.walk(top):
            here = Path(d)
            keep = {"build"} if here.name == "desktop" else set()       # desktop/build: the icon
            dirs[:] = [x for x in dirs if (x not in SKIP_DIRS or x in keep) and not (here / x).is_symlink()]
            for f in files:
                p = here / f
                want[p.relative_to(src).as_posix()] = p
        have = dst / part
        if have.is_dir():
            for d, _dirs, files in os.walk(have):
                for f in files:
                    p = Path(d) / f
                    if p.relative_to(dst).as_posix() not in want and "/node_modules" not in d:
                        p.unlink()
        for r, p in want.items():
            q, s = dst / r, p.stat()
            if q.exists() and q.stat().st_size == s.st_size and q.stat().st_mtime_ns == s.st_mtime_ns:
                continue
            q.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(p, q)


def source_sum() -> str:
    """What a firmware build is made of: fw/ without its tests, core/, instant/, build.py, tools/fw*.py"""
    h = hashlib.sha256()
    files = [ROOT / "build.py", *(ROOT / "tools").glob("fw*.py"), *(ROOT / "core").glob("*.[ch]"),
             *(ROOT / "instant").glob("[clr]*/*.[ch]")]
    for d, dirs, names in os.walk(ROOT / "fw"):
        dirs[:] = [x for x in dirs if x not in ("tests", "__pycache__", ".github") and not x.startswith("soul-v1-k")]
        files += [Path(d) / n for n in names if not n.endswith((".md", ".pyc")) and n != "metadata.h"]
    for f in sorted(files):
        h.update(rel(f).encode() + b"\0" + hashlib.sha256(f.read_bytes()).digest())
    return h.hexdigest()


class Runner:
    def __init__(self, a):
        self.a = a
        self.lock = threading.Lock()
        self.locks: dict[str, threading.Lock] = {}
        self.deps = next((Path(d).resolve() for d in (a.deps, os.environ.get("DEPS"), ROOT.parent / "deps", "/home/claude/deps")
                          if d and Path(d).is_dir()), None)
        self.stock = next((Path(s) for s in (a.stock, os.environ.get("STOCK_105C"), STOCK_DEFAULT) if s and Path(s).is_file()), None)
        self.files: dict[str, str] = {}
        self.sum = ""
        self.port = 0
        self.next_port = a.port + 1 if a.port else 0
        self.have: dict[str, str] = {}
        self.procs: set[subprocess.Popen] = set()

    # what is here
    def missing(self, need: str) -> str:
        if need in self.have:
            return self.have[need]
        why = ""
        if need == "stock":
            why = "" if self.stock else "no stock file (--stock)"
        elif need == "fake":
            why = "" if "fake" in self.files else "no stock file to make the pretend keyboards from"
        elif need == "deps":
            why = "" if self.deps else "no SDKs (--deps)"
        elif need == "tinyusb":
            why = "" if self.deps and (self.deps / "tinyusb/src").is_dir() else "no TinyUSB (--deps)"
        elif need == "electron":
            why = "" if self.electron() else "no Electron (set ELECTRON)"
        elif need == "playwright":
            r = sh(["node", "-e", 'const p=require("playwright");if(!require("fs").existsSync(p.chromium.executablePath()))process.exit(3)'], env=self.env())
            why = "" if r.returncode == 0 else "no Playwright or no Chromium"
            if r.returncode == 3 and sh(["node", "-e", 'require("playwright").chromium.launch().then((b)=>b.close())'], env=self.env()).returncode == 0:
                why = ""
        elif need == "git":
            why = "" if sh(["git", "-C", str(ROOT), "cat-file", "-e", self.old_commit()]).returncode == 0 else "no git history (shallow copy)"
        elif need == "unicorn214":
            # (The Python part of 2.1.0, the usual one, cannot flush its translated code)
            t = sh([sys.executable, "-c", "import unicorn;print(unicorn.__version__)"],
                   env={**os.environ, "PYTHONPATH": os.environ.get("UNICORN214", "")}).stdout.strip()
            why = "" if t and [int(x) for x in t.split(".")[:3]] >= [2, 1, 4] else \
                "no Python unicorn 2.1.4 (pip install --target DIR unicorn==2.1.4, then UNICORN214=DIR)"
        elif need.startswith("py:"):
            why = "" if sh([sys.executable, "-c", "import " + need[3:]]).returncode == 0 else f"no Python {need[3:]} (pip install {need[3:]})"
        elif need.startswith("bin:"):
            why = "" if shutil.which(need[4:]) else f"no {need[4:]}"
        self.have[need] = why
        return why

    def old_commit(self) -> str:
        m = re.search(r'old\("([0-9a-f]{7,40})"', (ROOT / "app/tests/soul_update_ui.cjs").read_text())
        return m.group(1) if m else "HEAD"

    def electron(self) -> str:
        for p in (os.environ.get("ELECTRON"), ROOT / "desktop/node_modules/electron/dist/electron",
                  self.deps and self.deps / "electron/electron"):
            if p and Path(p).is_file():
                return str(Path(p).resolve())
        return ""

    def env(self) -> dict:
        e = dict(os.environ)
        if "NODE_PATH" not in e:
            r = sh(["npm", "root", "-g"])
            e["NODE_PATH"] = r.stdout.strip()
        rv = self.deps and self.deps / "rv" / "bin"
        if rv and rv.is_dir():
            e["PATH"] += f":{rv}"
        e["PYTHONDONTWRITEBYTECODE"] = "1"
        return e

    def prepare(self, tests: list[Test]) -> None:
        WORK.mkdir(parents=True, exist_ok=True)
        self.only = open(WORK / "lock", "w")                # one run at a time in a checkout
        try:
            fcntl.flock(self.only, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            print("another run is busy in this checkout, waiting for it", flush=True)
            fcntl.flock(self.only, fcntl.LOCK_EX)
        (WORK / "log").mkdir(exist_ok=True)
        # Short: Chromium and Electron put a socket in here (107 letters at most)
        self.tmp = Path(tempfile.mkdtemp(prefix="soulhe-test-"))
        self.environ = self.env()
        soul = sorted((ROOT / "app/firmware").glob("Soul68HE-v*.bin"))
        if soul:
            self.files["soul68"] = str(soul[-1])
        if self.stock and any("{stock}" in c or "{fake}" in c or "{rows}" in c for t in tests for c in t.cmd) or \
           self.stock and any("stock" in t.needs for t in tests):
            # A copy of its own: the original is only read, once
            s = self.tmp / "stock-105c.bin"
            shutil.copyfile(self.stock, s)
            self.files["stock"] = str(s)
            for key, more in (("fake", []), ("rows", ["--break", "rows"])):
                out = self.tmp / f"{key}.bin"
                r = sh([sys.executable, str(ROOT / "app/tests/make_fake_stock.py"), str(s), str(out), *more])
                if r.returncode == 0:
                    self.files[key] = str(out)
                else:
                    print("make_fake_stock.py failed:\n" + r.stderr[-800:])
        if any(t.tree or t.builds or t.group == "build" or t.name.startswith("build/") for t in tests):
            mirror(ROOT, TREE, ["fw", "core", "tools", "app", "desktop", "instant", "build.py"])
            link, nm = TREE / "desktop/node_modules", ROOT / "desktop/node_modules"
            if nm.exists() and not link.exists():
                link.symlink_to(nm.resolve())
            self.sum = source_sum()
            for d in (TREE / "build").glob("*"):          # no test may read an old build
                if (d / "stamp").exists() and (d / "stamp").read_text() == self.sum:
                    self.overlay(d)
                else:
                    shutil.rmtree(d)
        if any("port" in t.needs for t in tests):
            app = str(ROOT / "app")

            class H(http.server.SimpleHTTPRequestHandler):
                extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".mjs": "text/javascript"}
                protocol_version = "HTTP/1.1"

                def log_message(self, *a):
                    pass

            class S(http.server.ThreadingHTTPServer):
                daemon_threads = True
                request_queue_size = 128

                def handle_error(self, *a):               # a page that closes half way
                    pass

            for again in range(20):                           # (a run that just ended may still hold it)
                try:
                    srv = S(("127.0.0.1", self.a.port), functools.partial(H, directory=app))
                    break
                except OSError:
                    if again == 19:
                        raise
                    time.sleep(0.5)
            self.port = srv.server_address[1]
            threading.Thread(target=srv.serve_forever, daemon=True).start()

    def free_port(self) -> int:
        with self.lock:
            while self.next_port:
                p, self.next_port = self.next_port, self.next_port + 1
                with socket.socket() as s:
                    if s.connect_ex(("127.0.0.1", p)):
                        return p
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            return s.getsockname()[1]

    # builds
    def overlay(self, build: Path) -> None:
        """A movable image's file and .json go where app/anyfw.mjs looks"""
        for f in (build / "_any").glob("*"):
            shutil.copyfile(f, TREE / "app/firmware/any" / f.name)

    def build(self, t: Test) -> tuple[int, str]:
        kb = t.name.removeprefix("build/")
        dest = TREE / "build" / kb
        if (dest / "stamp").exists() and (dest / "stamp").read_text() == self.sum:
            return 0, "(built before, nothing changed)"
        # Its own copy of the source: build.py writes fw/include/metadata.h,
        # app/firmware/any and, for soul-v1, a keyboard folder
        own = WORK / "bt" / kb
        shutil.rmtree(own, ignore_errors=True)
        for d in ("fw", "core", "tools", "instant"):    # (instant: soul-instant's loader and reader)
            shutil.copytree(TREE / d, own / d, ignore=shutil.ignore_patterns("tests", "__pycache__", "bench"))
        shutil.copytree(TREE / "app/firmware/any", own / "app/firmware/any")
        shutil.copy2(TREE / "build.py", own / "build.py")
        before = {f.name: f.read_bytes() for f in (own / "app/firmware/any").iterdir()}
        name = ["-k", kb]
        if m := re.fullmatch(r"(soul-v1)-k(\d+)", kb):
            name = ["-k", m.group(1), "--keys", m.group(2)]
        # (SOUL_ANY_DEST set outside would send a movable image elsewhere, and the
        # tests would run the file that was in app/firmware/any before)
        code, out = self.spawn([sys.executable, "build.py", *name, "--deps", str(self.deps), "-j", str(self.a.build_jobs)],
                               own, {**self.environ, "SOUL_ANY_DEST": str(own / "app/firmware/any")}, t.timeout)
        src = own / "build" / kb
        if code == 0:
            shutil.rmtree(src / "obj", ignore_errors=True)
            if (src / "firmware.bin").exists():
                shutil.copyfile(src / "firmware.bin", src / "raw.bin")
            if kb.startswith("soul-any-"):
                (src / "_any").mkdir()
                for f in (own / "app/firmware/any").iterdir():
                    if f.name != "fixed.json" and before.get(f.name) != f.read_bytes():
                        shutil.copyfile(f, src / "_any" / f.name)
            (src / "stamp").write_text(self.sum)
            shutil.rmtree(dest, ignore_errors=True)
            dest.parent.mkdir(exist_ok=True)
            shutil.move(src, dest)
            self.overlay(dest)
        shutil.rmtree(own, ignore_errors=True)
        # newlib's "_read is not implemented" is not worth reading
        out = "\n".join(x for x in out.splitlines() if "newlib" not in x and "libc_nano" not in x and "is not implemented" not in x)
        return code, out

    # one test
    def spawn(self, cmd, cwd, env, timeout) -> tuple[int, str]:
        with tempfile.TemporaryFile() as f:
            p = subprocess.Popen(cmd, cwd=cwd, env=env, stdout=f, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True)
            with self.lock:
                self.procs.add(p)
            try:
                code = p.wait(timeout)
            except subprocess.TimeoutExpired:
                code = -1
            finally:
                try:
                    os.killpg(p.pid, signal.SIGKILL)      # and what it started
                except ProcessLookupError:
                    pass
                p.wait()
                with self.lock:
                    self.procs.discard(p)
            f.seek(0)
            out = f.read().decode(errors="replace")
        return (code, out) if code != -1 else (124, out + f"\nno end after {timeout} s")

    def run(self, t: Test) -> None:
        t0 = time.time()
        try:
            if t.name.startswith("build/"):
                code, out = self.build(t)
            else:
                tmp = self.tmp / hashlib.md5(t.name.encode()).hexdigest()[:8]
                tmp.mkdir(exist_ok=True)

                def fill(s: str) -> str:
                    s = re.sub(r"\{b:([\w-]+)\}", lambda m: str(TREE / "build" / m.group(1)), s)
                    for k, v in {"tmp": str(tmp), "deps": str(self.deps), "electron": self.electron(),
                                 "core_cflags": core_cflags(), **self.files}.items():
                        s = s.replace("{" + k + "}", v)
                    return s

                cmd = [fill(c) for c in t.cmd]
                if any(re.fullmatch(r"\{(stock|fake|rows)\}", c) for c in cmd):
                    cmd = [c for c in cmd if not re.fullmatch(r"\{(stock|fake|rows)\}", c)]
                env = {**self.environ, "TMPDIR": str(tmp), "BIN_TAG": f"-{os.getpid()}", "BRIDGE_BIN": str(tmp / "bridge"),
                       "ELECTRON": self.electron(), "STOCK_105C": self.files.get("stock", "")}
                if "port" in t.needs:
                    env["PORT"] = str(self.port)
                if "ownport" in t.needs:
                    env["PORT"] = str(self.free_port())
                env.update({k: fill(v) for k, v in t.env.items()})
                cwd = TREE if t.tree else ROOT
                if cmd[0] == "python3":
                    cmd[0] = sys.executable
                code, out = self.spawn(cmd, cwd, env, t.timeout)
                out = out.replace(str(TREE), str(ROOT))
        except Exception as e:                              # noqa: BLE001  a fault here is a failed test, not the end
            code, out = 1, f"{type(e).__name__}: {e}"
        t.secs = time.time() - t0
        t.log = out
        lines = [x for x in out.splitlines() if x.strip()]
        t.state = "ok" if code == 0 else "FAIL"
        if code == 0 and lines and len(lines) <= 2 and re.match(r"skipp?(ed)?\b", lines[0], re.I):
            t.state, t.why = "skip", lines[0]
        elif code == 0:
            if any(re.match(r"FAIL\b", x) for x in lines):   # says FAIL and ends well: a broken test
                t.state, t.why = "FAIL", "prints FAIL but its exit code is 0"
            else:
                n = sum(bool(re.match(r"\(?skip", x)) or "checks skipped" in x for x in lines)
                t.why = f"{n} part{'s' * (n > 1)} skipped" if n else ""
        else:
            bad = [x for x in lines if re.search(r"\bFAIL|Error|error:|assert|Traceback|no end after", x)]
            t.why = f"exit {code}: " + (bad[0].strip() if bad else lines[-1].strip() if lines else "nothing printed")[:200]
        (WORK / "log" / (re.sub(r"[^\w.+-]", "_", t.name) + ".txt")).write_text(out)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--quick", action="store_true", help="no builds, no emulator, a few of the page tests")
    ap.add_argument("--all", action="store_true", help='the group "slow" too')
    ap.add_argument("--group", help="these groups, with commas: " + " ".join(GROUPS))
    ap.add_argument("--only", action="append", default=[], help="part of a name, or a regex; may be given again")
    ap.add_argument("--failed", action="store_true", help="only what failed last time")
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--jobs", "-j", type=int, default=max(2, os.cpu_count() or 4), help="tests at the same time (default: processors)")
    ap.add_argument("--pages", type=int, default=0, help="page tests at the same time (default: half of --jobs)")
    ap.add_argument("--build-jobs", type=int, default=2, help="compilers in one build")
    ap.add_argument("--port", type=int, default=0, help="first port to use (default: free ones)")
    ap.add_argument("--deps", help="SDK folder for build.py")
    ap.add_argument("--stock", help="MAD68 HE Limited stock file (only read)")
    ap.add_argument("-v", action="store_true", help="print every failed test's whole output")
    a = ap.parse_args()

    tests = find_tests()
    by = {t.name: t for t in tests}
    last_file = WORK / "last.json"
    last = json.loads(last_file.read_text()) if last_file.exists() else {}
    pick = [t for t in tests if a.all or a.group or a.only or a.failed or t.group != "slow"]
    if a.quick:
        pick = [t for t in pick if t.quick]
    if a.group:
        g = a.group.split(",")
        if bad := set(g) - set(GROUPS):
            ap.error(f"no group {', '.join(bad)}")
        pick = [t for t in pick if t.group in g]
    if a.only:
        pick = [t for t in pick if any(o in t.name or re.search(o, t.name) for o in a.only)]
    if a.failed:
        pick = [t for t in pick if last.get(t.name, {}).get("state") == "FAIL"]
    chosen = {t.name for t in pick}
    # The builds they need come along
    for t in list(pick):
        for b in t.builds:
            if "build/" + b not in chosen:
                chosen.add("build/" + b)
                pick.append(by["build/" + b])
    if a.list:
        for t in sorted(pick, key=lambda t: (GROUPS.index(t.group), t.name)):
            s = last.get(t.name, {})
            print(f"{t.group:8} {t.name:44} {s.get('state', ''):5} {s.get('secs', 0) or '':>6}  {t.file}")
        for f, why in NOT_TESTS.items():
            print(f"{'never':8} {f}: {why}")
        return 0
    if not pick:
        print("nothing to run")
        return 0

    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    r = Runner(a)
    r.prepare(pick)
    r.have["gcc"] = "" if shutil.which("arm-none-eabi-gcc") else "no arm-none-eabi-gcc"
    pages = a.pages or max(1, a.jobs // 2)
    # Longest first, by last time: the end is not one long test on its own
    guess = {"page": 15, "build": 60, "emu": 30, "slow": 90}
    waiting = sorted(pick, key=lambda t: (not t.name.startswith("build/"), -(last.get(t.name, {}).get("secs") or guess.get(t.group, 3))))
    running: dict[threading.Thread, Test] = {}
    done = 0
    t0 = time.time()
    print(f"{len(pick)} tests, {a.jobs} at a time" + (f", pages on port {r.port}" if r.port else ""), flush=True)

    def finish(t: Test) -> None:
        nonlocal done
        done += 1
        mark = {"ok": "ok  ", "FAIL": "FAIL", "skip": "skip"}[t.state]
        print(f"{mark} {done:3}/{len(pick)} {t.secs:6.1f}s {t.group:7} {t.name}" + (f"  ({t.why})" if t.why else ""), flush=True)
        if t.state == "FAIL":
            tail = t.log.splitlines() if a.v else [x for x in t.log.splitlines() if x.strip()][-14:]
            print("".join(f"        | {x[:240]}\n" for x in tail), end="", flush=True)

    try:
        while waiting or running:
            for th in [th for th in running if not th.is_alive()]:
                finish(running.pop(th))
            busy = list(running.values())
            for t in list(waiting):
                if len(running) >= a.jobs:
                    break
                blds = [by["build/" + b] for b in t.builds]
                why = next((w for n in t.needs if not n.endswith("?") and n not in ("port", "ownport") and (w := r.missing(n))), "")
                if not why:
                    why = next((f"{b.name} {'failed' if b.state == 'FAIL' else 'skipped: ' + b.why}" for b in blds if b.state in ("FAIL", "skip")), "")
                if why:
                    waiting.remove(t)
                    t.state, t.why = "skip", why
                    finish(t)
                    continue
                if any(not b.state for b in blds) or (t.lock and any(x.lock == t.lock for x in busy)):
                    continue
                if t.group == "page" and sum(x.group == "page" for x in busy) >= pages:
                    continue
                waiting.remove(t)
                th = threading.Thread(target=r.run, args=(t,), daemon=True)
                running[th] = t
                busy.append(t)
                th.start()
            time.sleep(0.05)
    except KeyboardInterrupt:
        for p in list(r.procs):
            try:
                os.killpg(p.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        print("\nstopped")

    ran = [t for t in pick if t.state]
    for t in ran:
        if not (t.group in ("build", "slow") and t.log.startswith("(built before")):
            last[t.name] = {"state": t.state, "secs": round(t.secs, 1), "why": t.why}
    last_file.write_text(json.dumps({k: v for k, v in last.items() if k in by}, indent=0, sort_keys=True))
    shutil.rmtree(r.tmp, ignore_errors=True)
    shutil.rmtree(WORK / "bt", ignore_errors=True)

    rows = []
    for g in GROUPS:
        ts = [t for t in ran if t.group == g]
        if ts:
            c = {s: sum(t.state == s for t in ts) for s in ("ok", "FAIL", "skip")}
            rows.append((g, c["ok"], c["FAIL"], c["skip"], sum(t.secs for t in ts), max(ts, key=lambda t: t.secs)))
    print(f"\n{'group':8} {'ok':>4} {'fail':>5} {'skip':>5} {'time':>7}  longest")
    for g, o, f, s, sec, m in rows:
        print(f"{g:8} {o:4} {f:5} {s:5} {sec:6.0f}s  {m.name} {m.secs:.0f}s")
    failed = [t for t in ran if t.state == "FAIL"]
    skipped = [t for t in ran if t.state == "skip"]
    if skipped:
        why: dict[str, list[str]] = {}
        for t in skipped:
            why.setdefault(t.why, []).append(t.name)
        print("\nskipped")
        for w, n in why.items():
            print(f"  {w}: {', '.join(n[:6])}{f' and {len(n) - 6} more' if len(n) > 6 else ''}")
    if failed:
        print("\nfailed (again with --failed; whole output in build/test-all/log)")
        for t in failed:
            print(f"  {t.name}  {t.file}\n      {t.why}")
    print(f"\n{len(ran) - len(failed) - len(skipped)} passed, {len(failed)} failed, {len(skipped)} skipped in {time.time() - t0:.0f} s")
    required_skips = [t for t in skipped if a.quick and not stock_skip(t.why)]
    if required_skips:
        print("\nrequired checks skipped:")
        for t in required_skips:
            print(f"  {t.name}  {t.why}")
    if out := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(out, "a") as f:
            f.write("| group | ok | failed | skipped |\n|---|---|---|---|\n" + "".join(f"| {g} | {o} | {x} | {s} |\n" for g, o, x, s, _, _ in rows))
            f.write("".join(f"\n- **{t.name}** `{t.why}`" for t in failed) + "\n")
            f.write("".join(f"\n- skipped **{t.name}** `{t.why}`" for t in required_skips) + "\n")
    return 1 if failed or required_skips or len(ran) < len(pick) else 0


if __name__ == "__main__":
    sys.exit(main())

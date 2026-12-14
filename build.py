#!/usr/bin/env python3
"""Build the Soul 68 HE firmware without PlatformIO.

    python build.py                    # default keyboard (mad68he-limited)
    python build.py -k mad60he         # any folder under fw/keyboards/
    python build.py --deps DIR         # where the SDKs live (default ../deps)

It runs the firmware's own PlatformIO helper scripts (validate, make, metadata)
with a stand-in for PlatformIO's `env`, then compiles with arm-none-eabi-gcc.
Outputs land in build/<keyboard>/: firmware.elf, firmware.bin (raw image for
the app address) and, when the keyboard allows it, the updater file
<keyboard>-<version>.bin in the vendor's container format.

SDKs it needs in --deps (git clone, no network at build time):
  tinyusb (tag 0.20.0), cmsis-core, cmsis-device-f4, stm32f4xx-hal-driver
  (STMicroelectronics GitHub), AT32F402_405_Firmware_Library (ArteryTek).
"""

from __future__ import annotations

import argparse
import glob
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FW = ROOT / "fw"
sys.path.insert(0, str(ROOT / "tools"))
import fwfile  # noqa: E402


class FakeEnv(dict):
    """Just enough of SCons' env for the libhmk helper scripts."""

    def __init__(self, keyboard: str):
        super().__init__(PIOENV=keyboard, PYTHONEXE=sys.executable)
        self.build_flags: list[str] = []
        self.src_filter: list[str] = []

    def Append(self, **kw):  # noqa: N802 (SCons name)
        self.build_flags += kw.get("BUILD_FLAGS", [])
        self.src_filter += kw.get("SRC_FILTER", [])

    def Execute(self, *_a, **_k):  # noqa: N802
        return 0


def run_helper(script: str, env: FakeEnv) -> None:
    code = (FW / "scripts" / script).read_text()
    g = {"__name__": "__main__", "__file__": str(FW / "scripts" / script), "Import": lambda _n: None, "env": env}
    exec(compile(code, script, "exec"), g)


def unquote(flag: str) -> str:
    # The helpers write -DNAME='value' for a shell; we call gcc without one.
    m = re.match(r"^(-D[^=]+=)'(.*)'$", flag, re.S)
    return m.group(1) + m.group(2) if m else flag


def tool(name: str) -> str:
    return f"arm-none-eabi-{name}"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("-k", "--keyboard", default="mad68he-limited")
    ap.add_argument("--deps", type=Path, default=ROOT.parent / "deps")
    ap.add_argument("-j", "--jobs", type=int, default=os.cpu_count() or 4)
    args = ap.parse_args()
    deps = args.deps.resolve()
    kb = args.keyboard

    kb_json = json.loads((FW / "keyboards" / kb / "keyboard.json").read_text())
    driver = kb_json["hardware"]["driver"]

    os.chdir(FW)
    sys.path.insert(0, str(FW / "scripts"))
    env = FakeEnv(kb)
    for s in ("validate.py", "make.py", "metadata.py"):
        run_helper(s, env)
    flags = [unquote(f) for f in env.build_flags]

    out = ROOT / "build" / kb
    obj_dir = out / "obj"
    if out.exists():
        shutil.rmtree(out)
    obj_dir.mkdir(parents=True)

    tusb = deps / "tinyusb" / "src"
    srcs = sorted(glob.glob(str(FW / "src" / "*.c")))
    srcs += sorted(glob.glob(str(FW / "src" / "hardware" / driver / "*.c")))
    # Soul logic, shared with the PC tests in core/
    srcs += [str(FW.parent / "core" / "soul_core.c")]
    tusb_srcs = [
        tusb / "tusb.c", tusb / "common" / "tusb_fifo.c", tusb / "device" / "usbd.c",
        tusb / "device" / "usbd_control.c", tusb / "class" / "hid" / "hid_device.c",
        tusb / "portable" / "synopsys" / "dwc2" / "dcd_dwc2.c",
        tusb / "portable" / "synopsys" / "dwc2" / "dwc2_common.c",
    ]
    inc = [f"-I{tusb}", f"-I{FW.parent / 'core'}"]
    mcu = ["-mcpu=cortex-m4", "-mthumb", "-mfpu=fpv4-sp-d16", "-mfloat-abi=hard"]
    sdk_srcs: list[Path] = []
    asm: list[Path] = []

    if driver == "stm32f405xx":
        hal = deps / "stm32f4xx-hal-driver"
        cdev = deps / "cmsis-device-f4"
        conf = obj_dir / "conf"
        conf.mkdir()
        shutil.copy(hal / "Inc" / "stm32f4xx_hal_conf_template.h", conf / "stm32f4xx_hal_conf.h")
        inc += [f"-I{conf}", f"-I{hal / 'Inc'}", f"-I{cdev / 'Include'}", f"-I{deps / 'cmsis-core' / 'CMSIS' / 'Core' / 'Include'}"]
        defs = ["-DSTM32F405xx", "-DUSE_HAL_DRIVER", "-DF_CPU=168000000L"]
        sdk_srcs += [p for p in sorted((hal / "Src").glob("*.c")) if "template" not in p.name]
        # The template forces VECT_TAB_OFFSET to 0, which would leave the
        # vector table on the vendor bootloader's (caught by the emulator
        # check). Use a copy that takes the offset from the build flags.
        sysfile = (cdev / "Source" / "Templates" / "system_stm32f4xx.c").read_text()
        forced = "#define VECT_TAB_OFFSET         0x00000000U"
        assert sysfile.count(forced) == 2, "system_stm32f4xx.c changed"
        sysfile = sysfile.replace(forced, "#ifndef VECT_TAB_OFFSET\n" + forced + "\n#endif")
        (conf / "system_stm32f4xx.c").write_text(sysfile)
        sdk_srcs += [conf / "system_stm32f4xx.c"]
        asm += [cdev / "Source" / "Templates" / "gcc" / "startup_stm32f405xx.s"]
    elif driver == "at32f405xx":
        lib = deps / "at32lib" / "libraries"
        inc += [f"-I{lib / 'drivers' / 'inc'}", f"-I{lib / 'cmsis' / 'cm4' / 'core_support'}",
                f"-I{lib / 'cmsis' / 'cm4' / 'device_support'}", f"-I{FW / 'hardware' / driver}"]
        defs = ["-DAT32F405RCT7", "-DUSE_STDPERIPH_DRIVER", "-DF_CPU=216000000L"]
        sdk_srcs += sorted((lib / "drivers" / "src").glob("*.c"))
        sdk_srcs += [lib / "cmsis" / "cm4" / "device_support" / "system_at32f402_405.c"]
        asm += [lib / "cmsis" / "cm4" / "device_support" / "startup" / "gcc" / "startup_at32f402_405.s"]
    else:
        sys.exit(f"unknown driver {driver}")

    common = mcu + ["-O2", "-g", "-ffunction-sections", "-fdata-sections", "-std=gnu17"] + defs + inc + [
        f for f in flags if not f.startswith("-Wl,")]
    warn_src = ["-Wall", "-Wextra", "-Werror", "-Wno-unused-parameter",
                "-Wdouble-promotion", "-Wstrict-prototypes", "-Wswitch-default"]

    jobs = []
    for s in srcs:
        jobs.append((Path(s), common + warn_src))
    for s in tusb_srcs + sdk_srcs:
        jobs.append((Path(s), common + ["-w"]))
    for s in asm:
        jobs.append((Path(s), mcu + ["-x", "assembler-with-cpp"]))

    objs = []
    procs = []
    for i, (src, cflags) in enumerate(jobs):
        o = obj_dir / f"{i:03d}_{src.stem}.o"
        objs.append(o)
        procs.append(subprocess.Popen([tool("gcc")] + cflags + ["-c", str(src), "-o", str(o)]))
        if len(procs) >= args.jobs:
            if procs.pop(0).wait():
                sys.exit("compile failed")
    for p in procs:
        if p.wait():
            sys.exit("compile failed")

    ld = FW / "linker" / kb_json.get("_soul", {}).get("ldscript", fwfile.default_ldscript(driver))
    elf = out / "firmware.elf"
    link = [tool("gcc")] + mcu + ["-Wl,--gc-sections", "-specs=nano.specs", "-specs=nosys.specs",
                                  f"-T{ld}", f"-Wl,-Map={out / 'firmware.map'}", "-Wl,--print-memory-usage"]
    link += [f for f in flags if f.startswith("-Wl,")]
    link += [str(o) for o in objs] + ["-o", str(elf), "-lm"]
    subprocess.run(link, check=True)
    raw = out / "firmware.bin"
    subprocess.run([tool("objcopy"), "-O", "binary", str(elf), str(raw)], check=True)
    subprocess.run([tool("size"), str(elf)], check=True)

    soul = kb_json.get("_soul", {})
    if soul.get("container"):
        c = soul["container"]
        image = raw.read_bytes()
        fwfile.check_image(image, int(c["app_base"], 16), int(c["max_image"], 16))
        ver = tuple(int(x, 16) for x in c["version"].split("."))
        blob = fwfile.pack(image, (int(c["app_vid"], 16), int(c["app_pid"], 16)),
                           (int(c["boot_vid"], 16), int(c["boot_pid"], 16)), ver)
        name = out / f"{kb}-v{c['version']}.bin"
        name.write_bytes(blob)
        print(f"updater file: {name} ({len(blob)} bytes)")
        if not soul.get("pins_verified"):
            print("WARNING: this board's pin map is NOT verified against the stock firmware. Do not flash.")
    print(f"built {elf}")


if __name__ == "__main__":
    main()

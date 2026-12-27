"""How much of the stack an emulator test uses: any of the emulator scripts,
with the RAM between the program's own and the stack's top painted before each
start and looked at afterwards.

    python fw/tests/stack_emu.py ELF SCRIPT.py [its arguments]

ELF is the image the script runs (for the symbols; it is not added to the
arguments). Prints the deepest use of all the boards the script made, and how
much was left to the end of the program's own RAM (_ebss). What a script does not play is
not measured: an interrupt on top of the deepest point of the main loop is only
as likely in it as on the keyboard.
"""
import runpy
import subprocess
import sys

import unicorn
from unicorn.arm_const import UC_ARM_REG_SP

PAINT = bytes.fromhex("a5c35a3c")


def main():
    elf, script = sys.argv[1:3]
    sym = {}
    for line in subprocess.run(["arm-none-eabi-nm", elf], capture_output=True, text=True, check=True).stdout.splitlines():
        p = line.split()
        if len(p) == 3:
            sym[p[2]] = int(p[0], 16)
    low, top = sym["_ebss"], sym["_estack"]
    low = low + 3 & ~3
    boards, start = [], unicorn.Uc.emu_start

    def painted(self, *a, **kw):
        if not getattr(self, "_painted", False):
            self._painted = True
            sp = min(self.reg_read(UC_ARM_REG_SP) or top, top)
            n = (sp - low) // 4 if low < sp <= top else (top - low) // 4
            self.mem_write(low, PAINT * n)
            boards.append((self, low + 4 * n))
        return start(self, *a, **kw)
    unicorn.Uc.emu_start = painted

    def tell():
        worst = 0
        for uc, sp in boards:
            m = bytes(uc.mem_read(low, sp - low))
            # (2 KB nobody touched end it: some scripts keep buffers of their own
            # further down)
            i = max(m.rfind(PAINT * 512) + 2048, 0) if PAINT * 512 in m else 0
            while i < len(m) and m[i:i + 4] == PAINT:
                i += 4
            worst = max(worst, top - low - i)
        print(f"stack: {worst} bytes at the deepest of {len(boards)} boards, {top - low} there, "
              f"{top - low - worst} left", flush=True)
    sys.argv = sys.argv[2:]
    sys.path.insert(0, script.rsplit("/", 1)[0] if "/" in script else ".")
    try:
        runpy.run_path(script, run_name="__main__")
    finally:
        # (not at exit: the boards are gone by then)
        tell()


main()

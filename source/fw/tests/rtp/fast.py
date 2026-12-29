# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.
"""The emulator tests' clock, counted in C instead of in Python.

The chain tests (fw/tests/chain/core.py and the chips' own) count time in a
Python function that Unicorn calls for every block of code: about 2.5 us of
PC time a block, 50 to 300 s for one second of a keyboard. A Rapid Trigger +
test needs 15 s of keyboard. Here the same count is kept by a few lines of C
(compiled once with the PC's cc, into the temp folder), which stop the
emulator only when Python has something to do: an event is due, an interrupt
waits, a watched address is reached. The model is the same one: a block costs
size // 3 cycles (at least one), times `slow`.

No C compiler: native() gives None and the caller keeps the Python way.
"""
import ctypes
import hashlib
import os
import subprocess
import tempfile
from pathlib import Path

from unicorn import UC_HOOK_BLOCK, UC_HOOK_CODE
from unicorn.unicorn_py3.unicorn import uc_hook_h, uclib

SOURCE = r"""
#include <stdint.h>
typedef struct {
  uint64_t cycles;   /* the clock */
  uint64_t deadline; /* stop when the clock is here */
  uint64_t block;    /* the block at hand */
  uint64_t watch[4]; /* blocks that stop */
  uint64_t lo, hi, add; /* blocks in lo..hi cost `add` cycles more */
  uint32_t slow;     /* cycles an instruction */
  uint32_t ask;      /* stop at every block (an interrupt waits) */
  uint32_t hit;      /* why it stopped: 1 time, 2 ask, 4 << i watch[i] */
  uint32_t skip;     /* the next block was counted already */
  uint32_t pc_reg, thumb;
  uint32_t div;      /* bytes a cycle (3) */
  uint32_t pad;
  uint64_t count;    /* instructions (fast_code) */
  int (*emu_stop)(void *);
  int (*reg_write)(void *, int, const void *);
} fast_t;

void fast_block(void *uc, uint64_t addr, uint32_t size, void *ud) {
  fast_t *s = (fast_t *)ud;
  if (s->skip) {
    s->skip = 0;
    return;
  }
  uint32_t c = size / s->div;
  if (!c)
    c = 1;
  s->block = addr;
  s->cycles += (uint64_t)c * s->slow;
  if (addr >= s->lo && addr < s->hi)
    s->cycles += s->add;
  uint32_t hit = 0;
  if (s->cycles >= s->deadline)
    hit |= 1;
  if (s->ask)
    hit |= 2;
  for (int i = 0; i < 4; i++)
    if (addr == s->watch[i])
      hit |= 4u << i;
  if (hit) {
    /* Stop before this block: the program counter is written as well (a
       stop alone may leave a stale one) */
    uint32_t pc = (uint32_t)addr | s->thumb;
    s->hit = hit;
    s->reg_write(uc, (int)s->pc_reg, &pc);
    s->emu_stop(uc);
  }
}

/* Every instruction: only counted */
void fast_code(void *uc, uint64_t addr, uint32_t size, void *ud) {
  ((fast_t *)ud)->count++;
}
"""


class State(ctypes.Structure):
    _fields_ = [("cycles", ctypes.c_uint64), ("deadline", ctypes.c_uint64), ("block", ctypes.c_uint64),
                ("watch", ctypes.c_uint64 * 4), ("lo", ctypes.c_uint64), ("hi", ctypes.c_uint64),
                ("add", ctypes.c_uint64), ("slow", ctypes.c_uint32), ("ask", ctypes.c_uint32),
                ("hit", ctypes.c_uint32), ("skip", ctypes.c_uint32), ("pc_reg", ctypes.c_uint32),
                ("thumb", ctypes.c_uint32), ("div", ctypes.c_uint32), ("pad", ctypes.c_uint32),
                ("count", ctypes.c_uint64), ("emu_stop", ctypes.c_void_p), ("reg_write", ctypes.c_void_p)]


NEVER = (1 << 63) - 1
_lib = []


def library():
    """The compiled hooks, or None"""
    if _lib:
        return _lib[0]
    name = "soul_emu_fast_" + hashlib.sha256(SOURCE.encode()).hexdigest()[:12]
    folder = Path(tempfile.gettempdir()) / f"{name}-{os.getuid()}"
    so = folder / "fast.so"
    lib = None
    try:
        if not so.exists():
            folder.mkdir(parents=True, exist_ok=True)
            c = folder / f"fast-{os.getpid()}.c"
            c.write_text(SOURCE)
            tmp = folder / f"fast-{os.getpid()}.so"
            subprocess.run([os.environ.get("CC", "cc"), "-O2", "-shared", "-fPIC", "-o", str(tmp), str(c)],
                           check=True, capture_output=True)
            os.replace(tmp, so)             # (several tests may start at once)
        lib = ctypes.CDLL(str(so))
    except (OSError, subprocess.CalledProcessError) as e:
        print(f"(no C compiler for the emulator's clock, it is counted in Python: {e})", flush=True)
    _lib.append(lib)
    return lib


def native(uc, pc_reg, thumb=0, slow=1, code=False, begin=1, end=0):
    """Count this emulator's blocks (or, code=True, its instructions between
    begin and end) in C -> the state, or None without a C compiler"""
    lib = library()
    if lib is None:
        return None
    st = State()
    st.deadline, st.slow, st.pc_reg, st.thumb, st.div = NEVER, slow, pc_reg, thumb, 3
    st.emu_stop = ctypes.cast(uclib.uc_emu_stop, ctypes.c_void_p).value
    st.reg_write = ctypes.cast(uclib.uc_reg_write, ctypes.c_void_p).value
    h = uc_hook_h()
    fn = lib.fast_code if code else lib.fast_block
    err = uclib.uc_hook_add(uc._uch, ctypes.byref(h), UC_HOOK_CODE if code else UC_HOOK_BLOCK,
                            ctypes.cast(fn, ctypes.c_void_p), ctypes.cast(ctypes.pointer(st), ctypes.c_void_p),
                            ctypes.c_uint64(begin), ctypes.c_uint64(end))
    if err:
        raise RuntimeError(f"uc_hook_add: {err}")
    st.handle = h.value
    return st

#!/usr/bin/env python3
# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.
"""Soul N32H on MCHOSE's Ace 68 Turbo 8K (3837:3028), in Unicorn: the keyboard
is modelled from what MCHOSE's own firmware V1.14 does (STOCK below, read out of
that file: docs/NATIONS.md), so a key only reads right when Soul converts the
input MCHOSE converts for it, with the multiplexer in MCHOSE's state.

    python3 check_n32h_turbo_emu.py build/soul-n32h

  1. The pins MCHOSE holds low are held low, the analog pins are never driven,
     and the finder's PB5 (the extra select bit) moves no real pin.
  2. Every key of the ready-made map (app/at32maps.mjs, through node): the
     finder's plain reading, with the selects driven and with the weak pulls.
  3. The scan that runs by itself: all 68 keys at every depth.

NOT a test on a keyboard.
"""
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
sys.path[:0] = [str(HERE), str(HERE.parents[2] / "tests" / "chain")]
import board_model as bm                    # noqa: E402
import check_n32h_chain_emu as chain        # noqa: E402
import check_n32h_emu as base               # noqa: E402
from unicorn import UC_HOOK_MEM_WRITE, Uc   # noqa: E402

TURBO_ID = 0x30283837
ok = bm.ok
PIN = base.pin
ANALOG = {PIN("A", n) for n in range(8)} | {PIN("C", n) for n in range(6)} | {
    PIN("B", 0), PIN("B", 1), PIN("E", 8), PIN("E", 9), PIN("F", 7), PIN("F", 8), PIN("D", 10), PIN("D", 11)}

# MCHOSE V1.14: key -> (multiplexer state PB3 + 2 * PB4, ADC, input). State
# None: not behind the multiplexer. The regular sequences are at 0x0800FB32 on,
# the default keys in the same order at 0x08032000.
STOCK = {}
for state, lines in enumerate((
        "1.2 E|2.11 .|1.5 3|2.5 J|1.4 Q|2.2 -|1.3 LShift|2.0 I|1.6 Backspace|2.13 V|1.7 PgUp|2.17 LCtrl|1.1 L|2.8 Right|1.12 Fn|3.2 Y|3.6 T",
        "2.11 ,|1.5 2|2.5 M|2.2 O|1.3 Esc|2.0 8|1.6 =|2.13 C|1.7 \\|2.17 LAlt|1.1 /|2.8 Left|1.12 Enter|3.2 G|3.6 5",
        "1.2 R|2.11 K|2.5 N|1.4 Z|2.2 P|1.3 Caps|2.0 U|1.6 ]|2.13 X|1.7 PgDn|1.1 ;|2.8 Up|1.12 RShift|2.9 Ins|3.2 H|3.6 F",
        "1.2 4|2.11 RAlt|2.5 Space|1.4 1|2.2 0|1.3 Tab|2.0 9|1.6 [|2.13 B|1.7 Del|2.17 Win|1.1 '|2.8 Down|1.12 RCtrl|3.2 7|3.6 6")):
    for part in lines.split("|"):
        where, key = part.split(" ")
        STOCK[key] = (state, *map(int, where.split(".")))
STOCK |= {"S": (None, 1, 15), "A": (None, 2, 1), "D": (None, 3, 7), "W": (None, 4, 13)}
KEY_AT = {v: k for k, v in STOCK.items()}


def ready_map():
    """The program's map: [[key name, site], ...], as MCHOSE names the keys"""
    js = ("import { READY_MAPS, mapKeys } from './app/at32maps.mjs';"
          "const m = READY_MAPS.find((x) => x.id === 'mchose-turbo8k');"
          "const names = { Shift: 'Shift', Ctrl: 'Ctrl', Alt: 'Alt' };"
          "process.stdout.write(JSON.stringify({ addr: m.addr, inputs: m.inputs, keys: mapKeys(m).map((k) =>"
          "[names[k.label] ? (/left/.test(k.where) ? 'L' : 'R') + k.label : k.label, k.site]) }));")
    r = subprocess.run(["node", "--input-type=module", "-e", js], cwd=ROOT, capture_output=True, text=True, check=True)
    return json.loads(r.stdout)


MAP = ready_map()
NAMES = [k for k, _ in MAP["keys"]]
bm.BOARDS["turbo8k"] = ([bm.stage(bm.BINARY, 8, MAP["addr"])], MAP["inputs"], len(NAMES), 1.2)
BANK = bm.PB(5)


class Turbo(chain.Kb):
    """What each input gives comes from STOCK and the real pins, not from the map"""

    def __init__(self, name="turbo8k", **options):
        self.ready = False
        some, bm.some = bm.some, lambda states, n: [s for _, s in MAP["keys"]]
        board_init, me = base.Board.__init__, self

        def with_id(self_, out, app_id=0, **k):
            board_init(self_, out, app_id=TURBO_ID, **k)
            me.bank_at = me.syms["n32h_bank"]
            me.uc.hook_add(UC_HOOK_MEM_WRITE, me._bank, begin=me.bank_at, end=me.bank_at + 3)
            me.bank = 0
        base.Board.__init__ = with_id
        try:
            super().__init__(name, **options)
        finally:
            base.Board.__init__, bm.some = board_init, some

    def _bank(self, uc, access, addr, size, value, data):
        self.bank = int(value == 1)
        if getattr(self, "board", None) and hasattr(self.board, "level"):
            self.fix()
            self.board.moved(self.cycles)

    def fix(self):
        b = self.board
        if getattr(b, "fixed", False):
            return
        b.fixed, level = True, b.level
        b.level = lambda p: self.bank if p == BANK else level(p)

    def state(self):
        """The multiplexer's, from the pins"""
        reg = lambda r: self.sh.get(base.GPIO0 + 0x400 + r, 0)  # noqa: E731
        s = 0
        for i, n in enumerate((3, 4)):
            driven = reg(0) >> 2 * n & 3 == 1
            s |= (reg(0x30) >> n & 1 if driven else reg(4) >> 2 * n & 3 == 1) << i
        return s

    def _wr(self, a, sz, v):
        w = a & ~3
        if getattr(self, "board", None) and hasattr(self.board, "level"):
            self.fix()
        if chain.A0 <= w < chain.A0 + 0x1000 and (w - chain.A0) % 0x400 == 8 and v & 1 << 28:
            n = (w - chain.A0) // 0x400 + 1
            ch = self.sh.get(w - 8 + 0x64, 0) & 31
            key = KEY_AT.get((None, n, ch)) or KEY_AT.get((self.state(), n, ch))
            assert self.cycles >= self.end.get(n, 0), "an ADC is started again before it is done"
            self.end[n] = self.cycles + chain.CONV
            b = self.board
            # (an input nobody asked the map for: told apart from every key)
            site = dict(MAP["keys"]).get(key)
            at = None if site is None else b.key_of[site]
            asked = b.sel is not None and at is not None and site // 16 == b.sel
            self.dat[n] = b.read(b.ch[site % 16], self.cycles + 100) if asked else 1111 if at is None else round(b.true(at))
            self.last_key = key
            self.settles.append((self.cycles - b.at) / chain.US)
            v &= ~(1 << 28)
            base.Board._wr(self, a, sz, v)
            return
        super()._wr(a, sz, v)
        if chain.GPIO <= w < chain.GPIO + 0x2000:
            assert not any(self.sh.get(chain.GPIO + p // 16 * 0x400, 0) >> 2 * (p % 16) & 3 in (1, 2) for p in ANALOG), \
                "an analog pin is driven"


def main():
    ok(len(STOCK) == 68 and len(KEY_AT) == 68, "MCHOSE's table: 68 keys, each on an input of its own")
    ok(sorted(NAMES) == sorted(STOCK), f"the ready-made map has the same keys ({len(NAMES)})")

    quick, base.Uc = base.Uc, Uc     # (one step at a time here, no short cuts)
    b = base.Board(chain.OUT, app_id=TURBO_ID)
    b.boot()
    gpio = lambda p, r: b.sh.get(base.GPIO0 + p // 16 * 0x400 + r, 0)  # noqa: E731
    mode = lambda p: gpio(p, 0) >> 2 * (p % 16) & 3  # noqa: E731
    held = [PIN("B", 5), PIN("A", 15), PIN("F", 10)]
    ok(all(mode(p) == 1 and not gpio(p, 0x30) >> p % 16 & 1 for p in held), "PB5, PA15 and PF10 are outputs, low")
    ok(mode(PIN("F", 5)) == 0, "PF5 (the lights) is left alone")
    b.call("sa_hw_adc", 0)
    ok(all(mode(p) == 3 for p in ANALOG), f"all {len(ANALOG)} pins MCHOSE reads are set to analog")
    ok(b.call("sa_hw_board") & 0xFF == 1 and b.call("sa_hw_vendor") & 0xFF == 0x20, "it says which keyboard it is")
    b.log.clear()
    follow = []
    for m, want in ((1, 1), (2, 0), (5, 1), (4, 0), (0, 0)):    # pull up, pull down, high, low, float
        b.call("sa_hw_pin_mode", BANK, m)
        follow.append(b.call("sa_hw_pin_read", BANK) & 0xFF == want)
    ok(all(follow) and b.call("sa_hw_drive_test", BANK, 1) & 0xFF == 1 and not b.log, "the finder's PB5 works like a pin and moves none")
    for m in (1, 2, 4, 5):
        b.call("sa_hw_pin_mode", 15, m)
    ok(not b.log, "the finder cannot reach PA15")

    # 2. The finder's plain reading, selects driven (4 low, 5 high) or pulled (2 down, 1 up)
    pb = [16 + 3, 16 + 4, BANK]
    ok(MAP["addr"] == pb and MAP["inputs"] == list(range(16)), "the map's select pins are PB3, PB4 and the extra bit")
    for name, (low, high) in {"driven": (4, 5), "weak pulls": (2, 1)}.items():
        wrong = []
        for key, site in MAP["keys"]:
            for i, p in enumerate(pb):
                b.call("sa_hw_pin_mode", p, high if site // 16 >> i & 1 else low)
            b.call("sa_hw_adc", site % 16)
            state, n, ch = STOCK[key]
            now = Turbo.state(b)
            if b.conversions[-1] != (n, ch) or (state is not None and now != state):
                wrong.append((key, b.conversions[-1], now))
        ok(not wrong, f"selects {name}: all 68 keys are read on MCHOSE's input in MCHOSE's state {wrong[:3]}")

    # 3. By itself
    base.Uc = quick
    bm.checks(Turbo, ["turbo8k"], ms=0.4)
    print(f"\n{len(bm.FAILS)} failed" if bm.FAILS else "\nall checks passed")
    sys.exit(1 if bm.FAILS else 0)


if __name__ == "__main__":
    main()

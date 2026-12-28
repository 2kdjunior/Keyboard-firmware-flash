#!/usr/bin/env python3
"""Make keyboard.json for the Wooting 80HE from openwoot's board tables.

    python3 fw/keyboards/wooting-80he/gen_keyboard.py

The sensor map (which multiplexer input and address reads which key), the
default keymap and the key positions below are copied from openwoot
(https://github.com/Mewski/openwoot, commit 0a2e4d0, files
boards/wooting-80he/src/scan.rs and boards/wooting-80he/src/keys.rs), which
is under the MIT licence:

    MIT License

    Copyright (c) 2026 Mewski

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.

Only the ANSI sensor map is used: the ISO key left of Z and the three
extra JIS keys are read by sensors that the ANSI map leaves out, and we do not
know whether those inputs float on an ANSI board, so they are not scanned.
(The ISO key right of ' reads the same sensor as the ANSI \\ key and sends the
same code, so it works.)
"""

import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))

# openwoot scan.rs, ANSI: [input][address] -> row << 5 | column, 0xFF = none.
# Inputs: PA0 ch0, PA1 ch1, PA2 ch2, PC1 ch11, PC5 ch15, PC4 ch14.
ANSI = [
    [0x44, 0x04, 0x24, 0x43, 0x03, 0x23, 0x42, 0x22, 0x02, 0x41, 0x01, 0x21, 0x00, 0x20, 0xFF, 0xFF],
    [0x82, 0xA2, 0x83, 0x84, 0x85, 0x64, 0x63, 0x62, 0x61, 0x40, 0x60, 0x80, 0xA0, 0xFF, 0xA1, 0xFF],
    [0x0A, 0x08, 0x29, 0x48, 0x28, 0x47, 0x27, 0x46, 0x26, 0x07, 0x06, 0x05, 0x25, 0x45, 0xFF, 0xFF],
    [0x88, 0x89, 0x8A, 0xAA, 0xAB, 0x69, 0x49, 0x68, 0x67, 0x66, 0x65, 0x86, 0xA6, 0x87, 0xFF, 0xFF],
    [0x2E, 0x2F, 0x4F, 0x50, 0x30, 0x10, 0x0F, 0x0E, 0x0D, 0x0C, 0x0B, 0x2A, 0x2B, 0x2C, 0xFF, 0xFF],
    [0xAC, 0x8E, 0xAE, 0xAF, 0xB0, 0x8F, 0x6E, 0x4E, 0x6B, 0x4C, 0x4B, 0x4A, 0x6A, 0x8B, 0xFF, 0xFF],
]

# openwoot keys.rs, base layer as Soul keycode names, 6 rows x 17 columns.
# None = no key there. The Wooting "mode" key (row 0, column 14) cycles the
# profiles here. JIS-only codes (Yen, Ro, Muhenkan, Henkan) sit on positions
# the ANSI map does not scan.
BASE = [
    ["KC_ESC", "KC_F1", "KC_F2", "KC_F3", "KC_F4", "KC_F5", "KC_F6", "KC_F7", "KC_F8", None,
     "KC_F9", "KC_F10", "KC_F11", "KC_F12", "PF_NEXT", "KC_PSCR", "KC_PAUS"],
    ["KC_GRV", "KC_1", "KC_2", "KC_3", "KC_4", "KC_5", "KC_6", "KC_7", "KC_8", "KC_9", "KC_0",
     "KC_MINS", "KC_EQL", "KC_INT3", "KC_BSPC", "KC_INS", "KC_PGUP"],
    ["KC_TAB", "KC_Q", "KC_W", "KC_E", "KC_R", "KC_T", "KC_Y", "KC_U", "KC_I", "KC_O", "KC_P",
     "KC_LBRC", "KC_RBRC", None, "KC_BSLS", "KC_DEL", "KC_PGDN"],
    ["KC_CAPS", "KC_A", "KC_S", "KC_D", "KC_F", "KC_G", "KC_H", "KC_J", "KC_K", "KC_L",
     "KC_SCLN", "KC_QUOT", "KC_BSLS", None, "KC_ENT", None, None],
    ["KC_LSFT", "KC_NUBS", "KC_Z", "KC_X", "KC_C", "KC_V", "KC_B", "KC_N", "KC_M", "KC_COMM",
     "KC_DOT", "KC_SLSH", "KC_INT1", None, "KC_RSFT", "KC_UP", None],
    ["KC_LCTL", "KC_LGUI", "KC_LALT", "KC_INT5", "KC_SPC", None, "KC_SPC", None, "KC_SPC",
     "KC_INT4", "KC_RALT", "KC_RGUI", "MO(1)", None, "KC_LEFT", "KC_DOWN", "KC_RGHT"],
]

# Fn layer: openwoot's layer 1, with Soul's own keys where openwoot has
# lighting or profile functions. (row, column) -> keycode.
FN = {
    (0, 14): "KC_MUTE", (0, 15): "KC_VOLD", (0, 16): "KC_VOLU",
    (1, 1): "PF(0)", (1, 2): "PF(1)", (1, 3): "PF(2)", (1, 4): "PF(3)",
    (1, 15): "KC_MPRV", (1, 16): "KC_MNXT",
    (2, 15): "KC_MSTP", (2, 16): "KC_MPLY",
    (3, 7): "KC_MPRV", (3, 8): "KC_MPLY", (3, 9): "KC_MNXT",
    (4, 8): "KC_MUTE", (4, 9): "KC_VOLD", (4, 10): "KC_VOLU", (4, 15): "KC_PGUP",
    (5, 1): "SP_GUI_LOCK",
    (5, 14): "KC_HOME", (5, 15): "KC_PGDN", (5, 16): "KC_END",
}

# openwoot keys.rs ANSI_GEOMETRY: (x, y, width) in hundredths of a key unit.
GEOMETRY = [
    [(0, 0, 100), (125, 0, 100), (225, 0, 100), (325, 0, 100), (425, 0, 100), (550, 0, 100),
     (650, 0, 100), (750, 0, 100), (850, 0, 100), None, (975, 0, 100), (1075, 0, 100),
     (1175, 0, 100), (1275, 0, 100), (1400, 0, 100), (1525, 0, 100), (1625, 0, 100)],
    [(0, 125, 100), (100, 125, 100), (200, 125, 100), (300, 125, 100), (400, 125, 100),
     (500, 125, 100), (600, 125, 100), (700, 125, 100), (800, 125, 100), (900, 125, 100),
     (1000, 125, 100), (1100, 125, 100), (1200, 125, 100), None, (1300, 125, 200),
     (1525, 125, 100), (1625, 125, 100)],
    [(0, 225, 150), (150, 225, 100), (250, 225, 100), (350, 225, 100), (450, 225, 100),
     (550, 225, 100), (650, 225, 100), (750, 225, 100), (850, 225, 100), (950, 225, 100),
     (1050, 225, 100), (1150, 225, 100), (1250, 225, 100), None, (1350, 225, 150),
     (1525, 225, 100), (1625, 225, 100)],
    [(0, 325, 175), (175, 325, 100), (275, 325, 100), (375, 325, 100), (475, 325, 100),
     (575, 325, 100), (675, 325, 100), (775, 325, 100), (875, 325, 100), (975, 325, 100),
     (1075, 325, 100), (1175, 325, 100), None, None, (1275, 325, 225), None, None],
    [(0, 425, 225), None, (225, 425, 100), (325, 425, 100), (425, 425, 100), (525, 425, 100),
     (625, 425, 100), (725, 425, 100), (825, 425, 100), (925, 425, 100), (1025, 425, 100),
     (1125, 425, 100), None, None, (1225, 425, 275), (1525, 425, 100), None],
    [(0, 525, 125), (125, 525, 125), (250, 525, 125), None, None, None, (375, 525, 625), None,
     None, None, (1000, 525, 125), (1125, 525, 125), (1250, 525, 125), None, (1425, 525, 100),
     (1525, 525, 100), (1625, 525, 100)],
]


def main():
    # One Soul key per scanned sensor, numbered in reading order of the board
    codes = sorted({c for row in ANSI for c in row if c != 0xFF},
                   key=lambda c: (c >> 5, c & 31))
    index = {c: i for i, c in enumerate(codes)}
    num_keys = len(codes)
    for c in codes:
        r, k = c >> 5, c & 31
        assert GEOMETRY[r][k] is not None, f"sensor {c:#x} has no position"
        assert BASE[r][k] is not None, f"sensor {c:#x} has no keycode"

    # [input][address] -> key + 1, 0 = none (make.py turns it to [address][input])
    matrix = [[index[c] + 1 if c != 0xFF else 0 for c in row] for row in ANSI]

    base = [BASE[c >> 5][c & 31] for c in codes]
    fn = [FN.get((c >> 5, c & 31), "KC_TRNS") for c in codes]
    blank = ["KC_TRNS"] * num_keys

    layout = []
    for r in range(6):
        row, cursor = [], 0
        for c in sorted((c for c in codes if c >> 5 == r), key=lambda c: GEOMETRY[r][c & 31][0]):
            x, y, w = GEOMETRY[r][c & 31]
            key = {"key": index[c]}
            if x != cursor:
                key["x"] = (x - cursor) / 100
            if not row and r == 1:
                key["y"] = 0.25
            if w != 100:
                key["w"] = w / 100
            row.append(key)
            cursor = x + w
        layout.append(row)

    esc = index[0x00]
    kb = {
        "name": "Soul 80HE",
        "manufacturer": "Soul",
        "maintainer": "Soul",
        "usb": {"vid": "0x1209", "pid": "0x0001", "port": "hs"},
        "keyboard": {
            "num_profiles": 4,
            "num_layers": 4,
            "num_keys": num_keys,
            "num_advanced_keys": 32,
            "num_macro_nodes": 128,
        },
        "wear_leveling": {"virtual_size": 16384, "write_log_size": 65536},
        "hardware": {"hse_value": 25000000, "driver": "gd32f4xx"},
        "analog": {
            "invert_adc": False,
            "mux": {
                "select": ["A8", "A9", "A10", "A11"],
                "input": ["A0", "A1", "A2", "C1", "C5", "C4"],
                "matrix": matrix,
            },
        },
        # Readings are folded around the zero-field level (2048 + |reading -
        # 2048|, see config.h), so a press always reads higher than rest. Not
        # measured on a board: the rest level calibrates itself down from
        # 4095, the bottom-out threshold is a guess that adapts after the
        # first full press of each key.
        "calibration": {"initial_rest_value": 4095, "initial_bottom_out_threshold": 400},
        "layout": {"keymap": layout},
        "keymap": [base, fn, blank, blank],
        "advanced_keys": [],
        "macros": {},
        "actuation": {"actuation_point": 116, "keys": []},
        "_soul": {
            "defines": {"SOUL_SPEED_MIN_DT_US": "290u"},
            "pins_verified": False,
            "pins_source": "openwoot 0a2e4d0 boards/wooting-80he (MIT, Copyright (c) 2026 Mewski), ANSI sensor map",
            "esc_key": esc,
            "wooting": {
                "stock_vid": "0x31E3",
                "stock_pid": "0x1400",
                "boot_vid": "0x31E3",
                "boot_pid": "0x140F",
                "app_base": "0x08008000",
                "block_size": 256,
                "max_blocks": 3936,
            },
        },
    }
    with open(os.path.join(HERE, "keyboard.json"), "w") as f:
        json.dump(kb, f, indent=2)
        f.write("\n")
    print(f"{num_keys} keys, Esc = key {esc}")


if __name__ == "__main__":
    main()

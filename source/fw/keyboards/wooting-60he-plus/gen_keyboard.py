#!/usr/bin/env python3
"""Make keyboard.json for the Wooting 60HE+ from openwoot's board tables.

    python3 fw/keyboards/wooting-60he-plus/gen_keyboard.py

The sensor map (which multiplexer input and address reads which key), the
default keymap and the key positions below are copied from openwoot
(https://github.com/Mewski/openwoot, commit 0a2e4d0, files
boards/wooting-60he-plus/src/scan.rs and boards/wooting-60he-plus/src/keys.rs),
which is under the MIT licence:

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

openwoot took the sensor map from the stock firmware and has not run it on a
60HE+. Only the ANSI map is used: the ISO key left of Z is read by a sensor
the ANSI map leaves out (input 0, address 9), so it is not scanned. The ISO
key right of ' reads the sensor of the ANSI \\ key and sends the same code.
"""

import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))

# openwoot scan.rs, ANSI: [input][address] -> row << 5 | column, 0xFF = none.
# Inputs: PA0 ch0, PA1 ch1, PA2 ch2, PA3 ch3. Row 0 carries no key.
ANSI = [
    [0x82, 0xA2, 0x23, 0x22, 0x21, 0x42, 0x41, 0x62, 0x61, 0xFF, 0x80, 0x60, 0x40, 0x20, 0xA0, 0xA1],
    [0x85, 0xA6, 0x86, 0x65, 0x46, 0x45, 0x27, 0x26, 0x64, 0x44, 0x25, 0x24, 0x43, 0x63, 0x83, 0x84],
    [0x89, 0xAA, 0x8A, 0x4A, 0x2A, 0x29, 0x49, 0x69, 0x68, 0x48, 0x28, 0x47, 0x67, 0x66, 0x87, 0x88],
    [0xAD, 0xAC, 0x8D, 0x6D, 0x4D, 0x2D, 0x2C, 0x4C, 0x2B, 0x4B, 0x6A, 0xAB, 0x8B, 0x6B, 0xFF, 0xFF],
]

# openwoot keys.rs, base layer as Soul keycode names, 6 rows x 14 columns.
# None = no key there.
BASE = [
    [None] * 14,
    ["KC_ESC", "KC_1", "KC_2", "KC_3", "KC_4", "KC_5", "KC_6", "KC_7", "KC_8", "KC_9", "KC_0",
     "KC_MINS", "KC_EQL", "KC_BSPC"],
    ["KC_TAB", "KC_Q", "KC_W", "KC_E", "KC_R", "KC_T", "KC_Y", "KC_U", "KC_I", "KC_O", "KC_P",
     "KC_LBRC", "KC_RBRC", "KC_BSLS"],
    ["KC_CAPS", "KC_A", "KC_S", "KC_D", "KC_F", "KC_G", "KC_H", "KC_J", "KC_K", "KC_L",
     "KC_SCLN", "KC_QUOT", "KC_BSLS", "KC_ENT"],
    ["KC_LSFT", "KC_NUBS", "KC_Z", "KC_X", "KC_C", "KC_V", "KC_B", "KC_N", "KC_M", "KC_COMM",
     "KC_DOT", "KC_SLSH", None, "KC_RSFT"],
    ["KC_LCTL", "KC_LGUI", "KC_LALT", None, "KC_SPC", None, "KC_SPC", None, "KC_SPC", None,
     "KC_RALT", "KC_APP", "KC_RCTL", "MO(1)"],
]

# Fn layer: openwoot's layer 1, with Soul's own keys where openwoot has
# lighting or profile functions. (row, column) -> keycode. Note: the
# openwoot base layer puts ESC's HID code 0x29 on the Esc key; Fn+Esc = `.
FN = {
    (1, 0): "KC_GRV",
    (1, 1): "KC_F1", (1, 2): "KC_F2", (1, 3): "KC_F3", (1, 4): "KC_F4", (1, 5): "KC_F5",
    (1, 6): "KC_F6", (1, 7): "KC_F7", (1, 8): "KC_F8", (1, 9): "KC_F9", (1, 10): "KC_F10",
    (1, 11): "KC_F11", (1, 12): "KC_F12", (1, 13): "KC_DEL",
    (2, 0): "KC_PSCR", (2, 2): "KC_PGUP",
    # openwoot: P, [ and ] pick analog profiles 1-3; Soul: O, P, [, ] pick 1-4
    (2, 9): "PF(0)", (2, 10): "PF(1)", (2, 11): "PF(2)", (2, 12): "PF(3)",
    (3, 1): "KC_HOME", (3, 2): "KC_PGDN", (3, 3): "KC_END",
    (3, 7): "KC_MPRV", (3, 8): "KC_MPLY", (3, 9): "KC_MNXT",
    # openwoot: the mode/profile toggle on Enter
    (3, 13): "PF_NEXT",
    (4, 8): "KC_MUTE", (4, 9): "KC_VOLD", (4, 10): "KC_VOLU", (4, 11): "KC_UP",
    (5, 1): "SP_GUI_LOCK",
    (5, 10): "KC_LEFT", (5, 11): "KC_DOWN", (5, 12): "KC_RGHT",
}

# openwoot keys.rs ANSI_GEOMETRY: (x, y, width) in hundredths of a key unit.
GEOMETRY = [
    [None] * 14,
    [(x * 100, 0, 100) for x in range(13)] + [(1300, 0, 200)],
    [(0, 100, 150)] + [(150 + 100 * i, 100, 100) for i in range(12)] + [(1350, 100, 150)],
    [(0, 200, 175)] + [(175 + 100 * i, 200, 100) for i in range(11)] + [None, (1275, 200, 225)],
    [(0, 300, 225), None] + [(225 + 100 * i, 300, 100) for i in range(10)] + [None, (1225, 300, 275)],
    [(0, 400, 125), (125, 400, 125), (250, 400, 125), None, None, None, (375, 400, 625), None,
     None, None, (1000, 400, 125), (1125, 400, 125), (1250, 400, 125), (1375, 400, 125)],
]


def main():
    codes = sorted({c for row in ANSI for c in row if c != 0xFF}, key=lambda c: (c >> 5, c & 31))
    index = {c: i for i, c in enumerate(codes)}
    num_keys = len(codes)
    assert num_keys == 61, num_keys   # openwoot's test: 61 keys ANSI
    for c in codes:
        r, k = c >> 5, c & 31
        assert GEOMETRY[r][k] is not None, f"sensor {c:#x} has no position"
        assert BASE[r][k] is not None, f"sensor {c:#x} has no keycode"
    for (r, k) in FN:
        assert (r << 5 | k) in index, f"Fn key {(r, k)} is not scanned"

    matrix = [[index[c] + 1 if c != 0xFF else 0 for c in row] for row in ANSI]
    base = [BASE[c >> 5][c & 31] for c in codes]
    fn = [FN.get((c >> 5, c & 31), "KC_TRNS") for c in codes]
    blank = ["KC_TRNS"] * num_keys

    layout = []
    for r in range(1, 6):
        row, cursor = [], 0
        for c in sorted((c for c in codes if c >> 5 == r), key=lambda c: GEOMETRY[r][c & 31][0]):
            x, y, w = GEOMETRY[r][c & 31]
            key = {"key": index[c]}
            if x != cursor:
                key["x"] = (x - cursor) / 100
            if w != 100:
                key["w"] = w / 100
            row.append(key)
            cursor = x + w
        layout.append(row)

    esc = index[0x20]
    kb = {
        "name": "Soul 60HE+",
        "manufacturer": "Soul",
        "maintainer": "Soul",
        "usb": {"vid": "0x1209", "pid": "0x0001", "port": "fs"},
        "keyboard": {
            "num_profiles": 4,
            "num_layers": 4,
            "num_keys": num_keys,
            "num_advanced_keys": 32,
            "num_macro_nodes": 128,
        },
        "wear_leveling": {"virtual_size": 16384, "write_log_size": 65536},
        "hardware": {"hse_value": 8000000, "driver": "gd32f30x"},
        "analog": {
            "invert_adc": False,
            "mux": {
                "select": ["B0", "B1", "B10", "B11"],
                "input": ["A0", "A1", "A2", "A3"],
                "matrix": matrix,
            },
        },
        # Readings are folded around the measured reference (2048 + |reading -
        # reference|, see config.h), so a press always reads higher than rest.
        # Not measured on a board: the rest level calibrates itself down from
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
            "pins_source": "openwoot 0a2e4d0 boards/wooting-60he-plus (MIT, Copyright (c) 2026 Mewski), ANSI sensor map",
            "esc_key": esc,
            "ldscript": "gd32f30x-wooting.ld",
            "wooting": {
                "stock_vid": "0x31E3",
                "stock_pid": "0x1320",
                "boot_vid": "0x31E3",
                "boot_pid": "0x132F",
                "app_base": "0x08007000",
                "block_size": 256,
                "max_blocks": 912,   # (0x08040000 - 0x08007000) / 256: code stays in the zero-wait flash
                "zero_wait_end": "0x08040000",
                "ram_end": "0x20010000",
                "report_size": 64,
            },
        },
    }
    with open(os.path.join(HERE, "keyboard.json"), "w") as f:
        json.dump(kb, f, indent=2)
        f.write("\n")
    print(f"{num_keys} keys, Esc = key {esc}")


if __name__ == "__main__":
    main()

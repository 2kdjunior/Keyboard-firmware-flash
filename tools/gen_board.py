#!/usr/bin/env python3
"""Write fw/keyboards/mad68he-limited/{keyboard.json,board_tables.h} from what
was read out of the stock MAD68 HE Limited firmware (373B:105C, v1.01).

Every hardware fact here comes from the stock image (research/STOCK-105C.md
says where); nothing is guessed. Run again after changing anything below:

    python tools/gen_board.py
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "fw" / "keyboards" / "mad68he-limited"
VIAL = ROOT / "research" / "stock-105c-vial.json"

# Stock ioline table at 0x08030848: 15 column outputs, then 5 row inputs.
# Row order confirmed by the ADC sequence at 0x08031F3C (VREFINT, PB1, ch3,
# ch2, ch1, ch0, ch7) and the scan loop at 0x080224B8.
COLS = ["A8", "A9", "A10", "A11", "A12", "A15", "C10", "C11", "C12", "D2",
        "B3", "B4", "B5", "B6", "B7"]
ROWS = ["A3", "A2", "A1", "A0", "A7"]

# Stock default keymap as the stock firmware reports it (HID usages by
# matrix slot, 5 x 15, 0 = no key). 0x409 = Fn (momentary layer 1).
STOCK_KEYMAP = [
    0x29, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x2d, 0x2e, 0x2a, 0x49,
    0x2b, 0x14, 0x1a, 0x08, 0x15, 0x17, 0x1c, 0x18, 0x0c, 0x12, 0x13, 0x2f, 0x30, 0x31, 0x4c,
    0x39, 0x04, 0x16, 0x07, 0x09, 0x0a, 0x0b, 0x0d, 0x0e, 0x0f, 0x33, 0x34, 0x00, 0x28, 0x4b,
    0xe1, 0x00, 0x1d, 0x1b, 0x06, 0x19, 0x05, 0x11, 0x10, 0x36, 0x37, 0x38, 0xe5, 0x52, 0x4e,
    0xe0, 0xe3, 0xe2, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0xe6, 0x409, 0xe4, 0x50, 0x51, 0x4f,
]

HID_NAMES = {
    0x04: "KC_A", 0x05: "KC_B", 0x06: "KC_C", 0x07: "KC_D", 0x08: "KC_E", 0x09: "KC_F",
    0x0a: "KC_G", 0x0b: "KC_H", 0x0c: "KC_I", 0x0d: "KC_J", 0x0e: "KC_K", 0x0f: "KC_L",
    0x10: "KC_M", 0x11: "KC_N", 0x12: "KC_O", 0x13: "KC_P", 0x14: "KC_Q", 0x15: "KC_R",
    0x16: "KC_S", 0x17: "KC_T", 0x18: "KC_U", 0x19: "KC_V", 0x1a: "KC_W", 0x1b: "KC_X",
    0x1c: "KC_Y", 0x1d: "KC_Z", 0x1e: "KC_1", 0x1f: "KC_2", 0x20: "KC_3", 0x21: "KC_4",
    0x22: "KC_5", 0x23: "KC_6", 0x24: "KC_7", 0x25: "KC_8", 0x26: "KC_9", 0x27: "KC_0",
    0x28: "KC_ENTER", 0x29: "KC_ESCAPE", 0x2a: "KC_BACKSPACE", 0x2b: "KC_TAB", 0x2c: "KC_SPACE",
    0x2d: "KC_MINUS", 0x2e: "KC_EQUAL", 0x2f: "KC_LEFT_BRACKET", 0x30: "KC_RIGHT_BRACKET",
    0x31: "KC_BACKSLASH", 0x33: "KC_SEMICOLON", 0x34: "KC_QUOTE", 0x36: "KC_COMMA",
    0x37: "KC_DOT", 0x38: "KC_SLASH", 0x39: "KC_CAPS_LOCK", 0x49: "KC_INSERT",
    0x4b: "KC_PAGE_UP", 0x4c: "KC_DELETE", 0x4e: "KC_PAGE_DOWN", 0x4f: "KC_RIGHT",
    0x50: "KC_LEFT", 0x51: "KC_DOWN", 0x52: "KC_UP",
    0xe0: "KC_LEFT_CTRL", 0xe1: "KC_LEFT_SHIFT", 0xe2: "KC_LEFT_ALT", 0xe3: "KC_LEFT_GUI",
    0xe4: "KC_RIGHT_CTRL", 0xe5: "KC_RIGHT_SHIFT", 0xe6: "KC_RIGHT_ALT",
    0x409: "MO(1)",
}

# Stock g_led_config at 0x08031F42: LED index per matrix slot (255 = none),
# x/y points and flags, 68 WS2812 on PC9 (TIM3_CH4, AF2).
LED_MATRIX = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
    [29, 28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 15],
    [30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 255, 42, 43],
    [57, 255, 56, 55, 54, 53, 52, 51, 50, 49, 48, 47, 46, 45, 44],
    [58, 59, 60, 255, 255, 255, 61, 255, 255, 62, 63, 64, 65, 66, 67],
]
LED_FLAGS = [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 5, 5, 5, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4,
             5, 5, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 5, 5, 5, 4, 5, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 5,
             5, 5, 5, 4, 5, 5, 5, 4, 4, 4]


def parse_vial_layout(vial: dict):
    """KLE rows -> list of rows of (row, col, width)."""
    rows = []
    for kle_row in vial["layouts"]["keymap"]:
        out, w = [], 1.0
        for item in kle_row:
            if isinstance(item, dict):
                w = item.get("w", w)
                continue
            r, c = (int(x) for x in item.split(","))
            out.append((r, c, w))
            w = 1.0
        rows.append(out)
    return rows


def main() -> None:
    vial = json.loads(VIAL.read_text())
    assert vial["matrix"] == {"rows": 5, "cols": 15}
    rows = parse_vial_layout(vial)

    # Key index = position in the visual layout, row by row
    keys = [(r, c, w) for row in rows for (r, c, w) in row]
    assert len(keys) == 68, len(keys)
    index = {(r, c): i for i, (r, c, _w) in enumerate(keys)}

    matrix = [[0] * len(COLS) for _ in ROWS]
    for (r, c), i in index.items():
        matrix[r][c] = i + 1  # 0 = no key

    # Every key the stock keymap names must exist in the layout and back
    for r in range(5):
        for c in range(15):
            code = STOCK_KEYMAP[r * 15 + c]
            assert (code != 0) == ((r, c) in index), f"slot {r},{c} keymap {code:#x} vs layout"
            assert (LED_MATRIX[r][c] != 255) == ((r, c) in index), f"slot {r},{c} LED vs layout"

    layout = []
    for row in rows:
        layout.append([{"key": index[(r, c)], **({"w": w} if w != 1 else {})} for (r, c, w) in row])

    base = [HID_NAMES[STOCK_KEYMAP[r * 15 + c]] for (r, c, _w) in keys]

    def key_at(name: str) -> int:
        return base.index(name)

    fn = ["KC_TRNS"] * 68
    fn[key_at("KC_ESCAPE")] = "KC_GRAVE"
    for n in range(1, 13):
        fn[key_at("KC_1") + n - 1] = f"KC_F{n}"
    fn[key_at("KC_INSERT")] = "KC_PRINT_SCREEN"
    fn[key_at("KC_DELETE")] = "KC_HOME"
    fn[key_at("KC_PAGE_UP")] = "KC_END"
    fn[key_at("KC_UP")] = "KC_AUDIO_VOL_UP"
    fn[key_at("KC_DOWN")] = "KC_AUDIO_VOL_DOWN"
    fn[key_at("KC_LEFT")] = "KC_MEDIA_PREV_TRACK"
    fn[key_at("KC_RIGHT")] = "KC_MEDIA_NEXT_TRACK"
    fn[key_at("KC_PAGE_DOWN")] = "KC_MEDIA_PLAY_PAUSE"
    fn[key_at("KC_LEFT_GUI")] = "SP_GUI_LOCK"
    fn[key_at("KC_N")] = "SP_NKRO_TOGGLE"
    fn[key_at("KC_M")] = "SP_MAC_MODE"
    fn[key_at("KC_BACKSLASH")] = "SP_WASD_SWAP"
    trns = ["KC_TRNS"] * 68

    kb = {
        "name": "Soul 68 HE",
        "manufacturer": "Soul",
        "maintainer": "Soul",
        "usb": {"vid": "0x1209", "pid": "0x0001", "port": "fs"},
        "keyboard": {"num_profiles": 4, "num_layers": 4, "num_keys": 68,
                     "num_advanced_keys": 32, "num_macro_nodes": 128},
        "wear_leveling": {"virtual_size": 16384, "write_log_size": 65536},
        "hardware": {"hse_value": 16000000, "driver": "stm32f405xx"},
        "analog": {"invert_adc": True, "mux": {"select": COLS, "input": ROWS, "one_hot": True,
                                                "active_low": True, "matrix": matrix}},
        "calibration": {"initial_rest_value": 2300, "initial_bottom_out_threshold": 650},
        "layout": {"keymap": layout},
        "keymap": [base, fn, trns, trns],
        "advanced_keys": [],
        "macros": {},
        "actuation": {"actuation_point": 116, "keys": []},
        "_soul": {
            "pins_verified": True,
            "pins_source": "stock MAD68 HE Limited 105C v1.01, sha256 ffb37b3db4a22d5d27b96869884d6f80c14dda4ccd486f20467449b040283bd2",
            "container": {"app_vid": "0x373B", "app_pid": "0x105C", "boot_vid": "0x373B", "boot_pid": "0x2027",
                          "version": "2.01", "app_base": "0x08020000", "max_image": "0x60000"},
        },
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "keyboard.json").write_text(json.dumps(kb, indent=2) + "\n")

    # LED tables in the shape the RGB driver wants
    led_of_key = [LED_MATRIX[r][c] for (r, c, _w) in keys]
    pts = {}
    for (r, c, _w) in keys:
        led = LED_MATRIX[r][c]
        # The stock points are 16 apart per column on a 0-224 grid; build ours
        # from the visual layout so effects sweep evenly
        pts[led] = None
    xs = {}
    for row_i, row in enumerate(rows):
        x = 0.0
        for (r, c, w) in row:
            xs[LED_MATRIX[r][c]] = (x + w / 2, row_i)
            x += w
    width = max(x for x, _ in xs.values())
    points = [(round(xs[i][0] / width * 224), xs[i][1] * 16) for i in range(68)]

    def c_array(v, per=16):
        items = [str(x) for x in v]
        lines = [", ".join(items[i:i + per]) for i in range(0, len(items), per)]
        return "{" + ", \\\n   ".join(lines) + "}"

    h = ["// Generated by tools/gen_board.py from the stock 105C firmware. Do not edit.",
         "#pragma once", "",
         "#define RGB_NUM_LEDS 68",
         "#define RGB_MATRIX_ROWS 5",
         "#define RGB_MATRIX_COLS 15",
         "#define RGB_LED_POINTS \\\n  {" + ", ".join(f"{{{x}, {y}}}" for x, y in points) + "}",
         "#define RGB_LED_FLAGS \\\n  " + c_array(LED_FLAGS),
         "#define RGB_KEY_LEDS \\\n  " + c_array(led_of_key),
         "#define RGB_MATRIX_LEDS \\\n  {" + ", \\\n   ".join(c_array(r, 15) for r in LED_MATRIX) + "}",
         f"#define RGB_CAPS_LOCK_KEY {key_at('KC_CAPS_LOCK')}",
         f"#define BOOTMAGIC_KEY {key_at('KC_ESCAPE')}",
         f"#define SOUL_KEY_A {key_at('KC_A')}",
         f"#define SOUL_KEY_D {key_at('KC_D')}",
         f"#define SOUL_KEY_W {key_at('KC_W')}",
         f"#define SOUL_KEY_S {key_at('KC_S')}",
         ""]
    (OUT / "board_tables.h").write_text("\n".join(h))
    print("wrote", OUT / "keyboard.json", "and board_tables.h")


if __name__ == "__main__":
    main()

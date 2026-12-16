#!/usr/bin/env python3
"""Soul build for the NuPhy Air75 HE from open-air75he's wiring table.

usage: python3 tools/gen_nuphy_air75he.py
       (then python3 tools/gen_neighbours.py fw/keyboards/soul-at32-nuphy)

Reads fw/keyboards/soul-at32-nuphy/open-air75he/keymap.json (copied from
androettop/open-air75he, GPL-3.0-or-later, see NOTICE.md there) and writes,
next to it:
  keyboard.json   the layout (rows and widths of the Air75 HE ANSI board),
                  the default keymap and the build settings
  nuphy_wiring.h  where the scan reads each key: ADC, multiplexer position,
                  ADC channel (src/hardware/at32f405xx/spi_adc_scan.c)

Key order is open-air75he's (rows, left to right), so key 0 is Esc.

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU General Public License as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later
version. See <https://www.gnu.org/licenses/>.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KB = ROOT / "fw" / "keyboards" / "soul-at32-nuphy"
SRC = KB / "open-air75he" / "keymap.json"

# Rows and key widths of the Air75 HE ANSI (open-air75he
# tools/codegen/gen_web_layout.py), in key order
ROWS = [
    [1] * 16,
    [1] * 13 + [2, 1],
    [1.5] + [1] * 12 + [1.5, 1],
    [1.75] + [1] * 11 + [2.25, 1],
    [2.25] + [1] * 10 + [1.75, 1, 1],
    [1.25, 1.25, 1.25, 6.25, 1, 1, 1, 1, 1, 1],
]

# HID usage -> libhmk keycode name (include/keycodes.h)
HID = {
    0x29: "KC_ESCAPE", 0x35: "KC_GRAVE", 0x2D: "KC_MINUS", 0x2E: "KC_EQUAL",
    0x2A: "KC_BACKSPACE", 0x2B: "KC_TAB", 0x2F: "KC_LEFT_BRACKET",
    0x30: "KC_RIGHT_BRACKET", 0x31: "KC_BACKSLASH", 0x39: "KC_CAPS_LOCK",
    0x33: "KC_SEMICOLON", 0x34: "KC_QUOTE", 0x28: "KC_ENTER", 0x36: "KC_COMMA",
    0x37: "KC_DOT", 0x38: "KC_SLASH", 0x2C: "KC_SPACE",
    0x46: "KC_PRINT_SCREEN", 0x49: "KC_INSERT", 0x4A: "KC_HOME",
    0x4B: "KC_PAGE_UP", 0x4C: "KC_DELETE", 0x4D: "KC_END", 0x4E: "KC_PAGE_DOWN",
    0x4F: "KC_RIGHT", 0x50: "KC_LEFT", 0x51: "KC_DOWN", 0x52: "KC_UP",
    0xE0: "KC_LEFT_CTRL", 0xE1: "KC_LEFT_SHIFT", 0xE2: "KC_LEFT_ALT",
    0xE3: "KC_LEFT_GUI", 0xE4: "KC_RIGHT_CTRL", 0xE5: "KC_RIGHT_SHIFT",
    0xE6: "KC_RIGHT_ALT", 0xE7: "KC_RIGHT_GUI",
    0x00: "MO(1)",  # Fn
}
HID.update({0x04 + i: f"KC_{chr(ord('A') + i)}" for i in range(26)})
HID.update({0x1E + i: f"KC_{(i + 1) % 10}" for i in range(10)})
HID.update({0x3A + i: f"KC_F{i + 1}" for i in range(12)})

# Fn layer, by the key's HID usage on layer 0
FN = {
    0x3A: "KC_BRIGHTNESS_DOWN", 0x3B: "KC_BRIGHTNESS_UP",
    0x40: "KC_MEDIA_PREV_TRACK", 0x41: "KC_MEDIA_PLAY_PAUSE",
    0x42: "KC_MEDIA_NEXT_TRACK", 0x43: "KC_AUDIO_MUTE",
    0x44: "KC_AUDIO_VOL_DOWN", 0x45: "KC_AUDIO_VOL_UP",
    0x31: "SP_WASD_SWAP", 0x11: "SP_NKRO_TOGGLE", 0x10: "SP_MAC_MODE",
    0xE3: "SP_GUI_LOCK",
}


def main() -> None:
    km = json.loads(SRC.read_text())
    assert len(km) == 84 == sum(len(r) for r in ROWS), "84 keys expected"
    sites = set()
    for k in km:
        assert k["adc"] in (0, 1) and 0 <= k["pos"] < 8 and 0 <= k["ch"] < 16, k
        site = (k["adc"], k["pos"], k["ch"])
        assert site not in sites, f"two keys on {site}"
        sites.add(site)
        assert k["pressed_delta"] < 0, "a pressed key reads lower on this board"

    layout, n = [], 0
    for widths in ROWS:
        row = []
        for w in widths:
            row.append({"key": n} if w == 1 else {"key": n, "w": w})
            n += 1
        layout.append(row)

    layer0 = [HID[k["hid"]] for k in km]
    layer1 = [FN.get(k["hid"], "KC_TRNS") for k in km]
    trns = ["KC_TRNS"] * len(km)
    idx = {k["hid"]: i for i, k in enumerate(km)}
    travel = min(-k["pressed_delta"] for k in km)

    kb = {
        "name": "Soul AT32 HE (NuPhy Air75 HE)",
        "manufacturer": "Soul",
        "maintainer": "Soul",
        "usb": {"vid": "0x1209", "pid": "0x0001", "port": "hs"},
        "keyboard": {"num_profiles": 4, "num_layers": 4, "num_keys": len(km),
                     "num_advanced_keys": 32, "num_macro_nodes": 128},
        # 16 KB settings + 16 KB log = 0x08037800-0x0803F7FF; the page below
        # (0x08037000) is Soul's spare page. All of it is the area
        # open-air75he keeps its own settings in, below NuPhy's marker sector.
        "wear_leveling": {"virtual_size": 16384, "write_log_size": 16384},
        "hardware": {"hse_value": 12000000, "driver": "at32f405xx"},
        # The keys are read by spi_adc_scan.c (SOUL_SPI_ADC_SCAN), not by the
        # chip's own ADC: this entry only satisfies the schema.
        "analog": {"invert_adc": True, "raw": {"input": ["A0"], "vector": [1]}},
        # Rest about 2900, a full press about 1400 lower (12-bit); the
        # bottom-out value learns upward from a little under the smallest
        # full press open-air75he measured
        "calibration": {"initial_rest_value": 4095,
                        "initial_bottom_out_threshold": (travel // 100) * 100 - 100},
        "layout": {"keymap": layout},
        "keymap": [layer0, layer1, trns, trns],
        "advanced_keys": [],
        "macros": {},
        "actuation": {"actuation_point": 116, "keys": []},
        "_soul": {
            "pins_verified": True,
            "pins_source": "androettop/open-air75he firmware/keymap.json @ 53a5af8 (GPL-3.0-or-later), "
                           "a shipping firmware for this board",
            "ldscript": "at32f405-soul-vendor.ld",
            "flash_kb": 254,
            "spi_adc": True,
            "note": "NuPhy Air75 HE (19F5:6120, update mode 19F5:6F10). Installed through NuPhy's own "
                    "bootloader: app at 0x08005000, code ends before 0x08020000; the image carries "
                    "NuPhy's identity block at 0x08020000 and the flag byte 0x50 at 0x08020800. "
                    "Settings 0x08037000-0x0803F7FF; the bootloader (below 0x08005000), the identity "
                    "block and the marker sector 0x0803F800 are never written. Safety net: "
                    "include/soul_vendor.h. See README.md.",
            "vendor": {
                "name": "nuphy",
                "app_origin": "0x08005000",
                "header_size": "0x0",
                "app_limit": "0x08020000",
                "tail": [
                    {"at": "0x08020000", "hex": "f519206110 01f508".replace(" ", "")},
                    {"at": "0x08020800", "hex": "50" + "ff" * 63},
                ],
            },
        },
    }
    (KB / "keyboard.json").write_text(json.dumps(kb, indent=2, ensure_ascii=False) + "\n")

    def key(hid: int) -> int:
        return idx[hid]

    lines = [
        "// Generated by tools/gen_nuphy_air75he.py from open-air75he/keymap.json",
        "// (androettop/open-air75he, GPL-3.0-or-later; see open-air75he/NOTICE.md).",
        "// Do not edit.",
        "#pragma once",
        "",
        "// Where the scan reads each key, in key order: {ADC (0 = SPI1, 1 = SPI3),",
        "// multiplexer position, ADC channel}",
        f"#define SPI_ADC_NUM_POSITIONS {max(k['pos'] for k in km) + 1}",
        "#define SPI_ADC_KEYS \\",
        "  {\\",
    ]
    for k in km:
        name = k["key"].split(" (")[0].replace("\\", "backslash")
        lines.append(f"  {{{k['adc']}, {k['pos']}, {k['ch']:2d}}}, /* {name} */ \\")
    lines += ["  }", ""]
    lines += [
        "// Keys Soul gives a role by default",
        f"#define BOOTMAGIC_KEY {key(0x29)}  // Esc",
        f"#define SOUL_KEY_A {key(0x04)}",
        f"#define SOUL_KEY_D {key(0x07)}",
        f"#define SOUL_KEY_W {key(0x1A)}",
        f"#define SOUL_KEY_S {key(0x16)}",
        "",
    ]
    (KB / "nuphy_wiring.h").write_text("\n".join(lines))
    print(f"wrote {KB / 'keyboard.json'} and nuphy_wiring.h ({len(km)} keys, smallest travel {travel})")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Write keyboard.json for Soul N32G (docs/MCHOSE.md).

Nothing about a board is compiled in: the wiring block (include/soul_at32.h,
the same format as Soul AT32) is written on the keyboard by the Soul HE key
finder. The placeholder analog input, layout and keymap here never reach a
keyboard. Sizes are set for the N32G43x's 32 KB of RAM: NUM_KEYS keys, one
profile, two layers (base + Fn), a 2 KB settings space.

    python3 gen_keyboard.py
"""
import json
from pathlib import Path

NUM_KEYS = 61
LAYERS = 2

kb = {
    "name": "Soul N32G HE",
    "manufacturer": "Soul",
    "maintainer": "Soul",
    "usb": {"vid": "0x1209", "pid": "0x0001", "port": "fs"},
    "keyboard": {"num_profiles": 1, "num_layers": LAYERS, "num_keys": NUM_KEYS,
                 "num_advanced_keys": 8, "num_macro_nodes": 16},
    "wear_leveling": {"virtual_size": 2048, "write_log_size": 8192},
    "hardware": {"hse_value": 8000000, "driver": "n32g43x"},
    "analog": {"invert_adc": False, "raw": {"input": ["A0"], "vector": [1]}},
    "calibration": {"initial_rest_value": 4095, "initial_bottom_out_threshold": 400},
    "layout": {"keymap": [[{"key": k} for k in range(r, min(r + 15, NUM_KEYS))]
                          for r in range(0, NUM_KEYS, 15)]},
    "keymap": [["KC_NO"] * NUM_KEYS for _ in range(LAYERS)],
    "advanced_keys": [],
    "macros": {},
    "actuation": {"actuation_point": 116, "keys": []},
    "_soul": {
        "pins_verified": False,
        "at32_universal": True,
        "ldscript": "n32g43x-mchose.ld",
        # Structure sizes, seen alike by every file (32 KB of RAM): no Key
        # Print recording (8 KB at 64 keys, core/soul_core.h) and no rest
        # noise measurement (2.4 KB, include/soul.h: the fixed noise floor)
        "defines": {"SOUL_KP_KEYS": 1, "SOUL_NOISE_KEYS": 1},
        "note": ("RESEARCH BUILD, not offered: any Nations N32G43x Hall effect keyboard behind the MCHOSE "
                 "Ace 60 bootloader (41E4:2102, app at 0x08004000). The same universal key finder as Soul AT32 "
                 "(src/soul_at32.c, unchanged) through an N32G43x chip layer (src/hardware/n32g43x). Up to "
                 f"{NUM_KEYS} keys, one profile, two layers (32 KB of RAM). NOT tried on a keyboard. "
                 "docs/MCHOSE.md."),
    },
}
out = Path(__file__).with_name("keyboard.json")
out.write_text(json.dumps(kb, indent=2) + "\n")
print(f"wrote {out}")

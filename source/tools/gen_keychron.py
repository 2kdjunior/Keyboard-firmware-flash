#!/usr/bin/env python3
# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version.
#
# This program is distributed in the hope that it will be useful, but WITHOUT
# ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
# FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
# details.
#
# You should have received a copy of the GNU General Public License along with
# this program. If not, see <https://www.gnu.org/licenses/>.

"""Write a Soul build target for every Keychron / Lemokey Hall effect board.

    python3 -I tools/gen_keychron.py --qmk /home/claude/deps/keychron-qmk

reads Keychron's public GPL QMK fork (github.com/Keychron/qmk_firmware, branch
2025q3, pinned below) and writes, for each of the 35 layout variants,
fw/keyboards/keychron-<model>-<variant>/ with

  keyboard.json  STM32F401xC at 72 MHz, the rows (one ADC pin each) and the
                 74HC164 column shift register, the key matrix, the knob's push
                 switch as a digital key, the physical layout and the default
                 keymap (Windows layers 0/1, Mac layers 2/3, extra Fn layers
                 after them)
  config.h       the pins around the scan (sensor power, the radio module held
                 in reset, LED driver shutdown, EEPROM write protect, USB power
                 sense, mode and OS switches), Keychron's ADC timing, the
                 distance table and the Soul settings

plus tools/keychron_targets.json (USB PID -> target, for the installer) and a
summary on stdout. It only reads text files; nothing from the checkout is run.
Every variant is checked: layout <-> matrix mask <-> keymap counts, one key per
matrix slot, only the knob's push switch off the Hall sensor matrix.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
KEYBOARDS = ROOT / "fw" / "keyboards"

# The checkout the tables were checked against (branch 2025q3, 2026-10-30)
PINNED_COMMIT = "57e682caa0a821e6de1b589e6f983f266151ab02"
SOURCE_URL = "https://github.com/Keychron/qmk_firmware"

# ADC1 inputs on the F401 (the same list as fw/scripts/drivers.py)
ADC_PINS = ["A0", "A1", "A2", "A3", "A4", "A5", "A6", "A7", "B0", "B1",
            "C0", "C1", "C2", "C3", "C4", "C5"]

# Raw ADC levels (before Soul's invert_adc) a knob push switch reports: about
# Keychron's rest level (DEFAULT_ZERO_TRAVEL_VALUE 3000) when up, and 1100
# below it when down (more than a full key press, so it reads as fully down)
DIGITAL_REST = 3000
DIGITAL_PRESSED = 1900

# Keychron-only keycodes -> Soul. None = nothing (KC_TRNS on Fn layers, KC_NO
# on base layers): lighting (Soul has no SNLED27351 driver yet), Bluetooth /
# 2.4 GHz (Soul is wired only), Keychron's Windows/Mac shortcut macros.
KEYCODE_MAP = {
    "KC_LOPTN": "KC_LEFT_ALT", "KC_ROPTN": "KC_RIGHT_ALT",
    "KC_LCMMD": "KC_LEFT_GUI", "KC_RCMMD": "KC_RIGHT_GUI",
    "KC_MCTRL": "KC_MISSION_CONTROL", "KC_LNPAD": "KC_LAUNCHPAD",
    "NK_TOGG": "SP_NKRO_TOGGLE", "GU_TOGG": "SP_GUI_LOCK",
    "KC_TILD": "KC_GRAVE",
    "KC_TASK": None, "KC_FILE": None, "KC_SNAP": None, "KC_SIRI": None,
    "KC_CTANA": None, "BAT_LVL": None, "P2P4G": None,
}
DROP_PREFIXES = ("UG_", "RGB_", "BT_HST", "MC_")


def load_json(p: Path) -> dict:
    return json.loads(re.sub(r"(?m)^\s*//.*$", "", p.read_text()))


def merge(a: dict, b: dict) -> dict:
    r = dict(a)
    for k, v in b.items():
        r[k] = merge(r[k], v) if isinstance(v, dict) and isinstance(r.get(k), dict) else v
    return r


def defines(*paths: Path) -> dict[str, str]:
    """#define NAME VALUE from config headers, later files win. Every branch
    of an #if counts (the stock build turns wireless and RGB on)."""
    d: dict[str, str] = {}
    for p in paths:
        if p.exists():
            for m in re.finditer(r"#\s*define\s+(\w+)[ \t]+([^\n/\\]*)", p.read_text()):
                d[m.group(1)] = m.group(2).strip()
    return d


def mask_of(cfile: Path) -> list[int]:
    m = re.search(r"analog_matrix_mask\[\]\s*=\s*\{(.*?)\};", cfile.read_text(), re.S)
    if not m:
        raise ValueError(f"{cfile}: no analog_matrix_mask")
    return [int(v, 2) for v in re.findall(r"0b([01]+)", m.group(1))]


def split_args(text: str) -> list[str]:
    out, depth, cur = [], 0, ""
    for ch in text:
        depth += (ch == "(") - (ch == ")")
        if ch == "," and depth == 0:
            out.append(cur.strip())
            cur = ""
        else:
            cur += ch
    if cur.strip():
        out.append(cur.strip())
    return out


def keymap_layers(kmfile: Path) -> tuple[list[str], dict[str, list[str]]]:
    """Layer names in enum order and each layer's keycodes, in layout order."""
    t = re.sub(r"/\*.*?\*/", "", kmfile.read_text(), flags=re.S)
    t = re.sub(r"//[^\n]*", "", t)
    em = re.search(r"enum\s+\w*\s*\{(.*?)\}", t, re.S)
    names = [re.sub(r"\s*=.*", "", n).strip() for n in em.group(1).split(",") if n.strip()]
    macros = {m.group(1): m.group(2).strip() for m in re.finditer(r"#\s*define\s+(\w+)\s+([^\n]+)", t)}
    body = t[t.index("keymaps[]"):]
    layers: dict[str, list[str]] = {}
    for m in re.finditer(r"\[\s*(\w+)\s*\]\s*=\s*LAYOUT\w*\(", body):
        i = m.end()
        depth = 1
        j = i
        while depth:
            depth += (body[j] == "(") - (body[j] == ")")
            j += 1
        keys = [macros.get(k, k) for k in split_args(body[i:j - 1])]
        layers[m.group(1)] = keys
    return names, layers


def soul_names() -> set[str]:
    text = (ROOT / "fw" / "include" / "keycodes.h").read_text()
    return set(re.findall(r"\b([A-Z][A-Z0-9_]+)\s*=", text))


def soul_keycode(kc: str, layer_index: dict[str, int], names: set[str], base: bool,
                 unknown: set[str]) -> str:
    none = "KC_NO" if base else "KC_TRNS"
    if kc in ("_______", "KC_TRNS", "KC_TRANSPARENT"):
        return "KC_TRNS"
    if kc in ("XXXXXXX", "KC_NO"):
        return "KC_NO"
    m = re.fullmatch(r"(MO|TO|DF|OSL)\((\w+)\)", kc)
    if m:
        target = m.group(2)
        n = layer_index.get(target, int(target) if target.isdigit() else None)
        if n is None:
            raise ValueError(f"layer {target} unknown")
        return f"{m.group(1)}({n})"
    if kc in KEYCODE_MAP:
        return KEYCODE_MAP[kc] or none
    if kc.startswith(DROP_PREFIXES):
        return none
    if kc in names:
        return kc
    unknown.add(kc)
    return none


def soul_layer_order(names: list[str]) -> list[str]:
    """Windows base + Fn first (Soul layer 0/1), then Mac base + Fn (2/3),
    then the rest in Keychron's order. Boards with BASE/FN keep their order."""
    order: list[str] = []
    win = [n for n in names if n.startswith("WIN_")]
    mac = [n for n in names if n.startswith("MAC_")]
    if win and mac:
        order = win + mac
    order += [n for n in names if n not in order]
    return order


def layout_rows(layout: list[dict]) -> list[list[dict]]:
    """hmkconf / KLE rows: x and y on a key are offsets from where the key
    before it ended (y carries over to later rows, each row adds 1)."""
    rows: dict[int, list[tuple[int, dict]]] = {}
    for i, k in enumerate(layout):
        rows.setdefault(int(k["y"] + 0.3), []).append((i, k))
    out = []
    cur_y = -1.0
    for r in sorted(rows):
        cur_y += 1
        cur_x = 0.0
        row = []
        for i, k in sorted(rows[r], key=lambda e: (e[1]["x"], e[1]["y"])):
            e: dict = {"key": i}
            dx = round(k["x"] - cur_x, 4)
            dy = round(k["y"] - cur_y, 4)
            if dx:
                e["x"] = dx
            if dy:
                e["y"] = dy
            if k.get("w", 1) != 1:
                e["w"] = k["w"]
            if k.get("h", 1) != 1:
                e["h"] = k["h"]
            cur_x = k["x"] + k.get("w", 1)
            cur_y = k["y"]
            row.append(e)
        out.append(row)
    return out


def pin_c(name: str) -> tuple[str, str]:
    return f"GPIO{name[0]}", f"GPIO_PIN_{int(name[1:])}"


def model_name(brand: str, kb: str) -> str:
    base = kb[:-3].upper()  # "q1_he" -> "Q1"
    return f"{brand.capitalize()} {base} HE"


def variant_name(v: str) -> str:
    return v.replace("_encoder", "")


def target_name(brand: str, kb: str, v: str) -> str:
    model = kb.replace("_he", "he")
    prefix = "keychron" if brand == "keychron" else "keychron-lemokey"
    return f"{prefix}-{model}-{variant_name(v)}"


def build_variant(qmk: Path, brand: str, kb: str, v: str, names: set[str]) -> dict:
    kd = qmk / "keyboards" / brand / kb
    vd = kd / v
    info = load_json(kd / "info.json")
    j = merge(info, load_json(vd / "keyboard.json"))
    cfg = defines(kd / "config.h", vd / "config.h")
    if j.get("processor") != "STM32F401":
        raise ValueError(f"processor {j.get('processor')}")
    if not j["matrix_pins"].get("custom"):
        raise ValueError("not Keychron's custom analog matrix")
    rows = j["matrix_pins"]["rows"]
    ncols = len(j["matrix_pins"]["cols"])
    if not all(r in ADC_PINS for r in rows):
        raise ValueError(f"row pins {rows} not all ADC inputs")
    mask = mask_of(vd / f"{v}.c")
    if len(mask) != len(rows):
        raise ValueError("mask rows")
    layout_key, lay = next(iter(j["layouts"].items()))
    layout = lay["layout"]
    n = len(layout)

    # Matrix: mux.matrix[row][column] = key index + 1, 0 = no key
    mux = [[0] * ncols for _ in rows]
    digital = []
    seen = set()
    enc = None
    if "ENCODER_SWITCH_PIN" in cfg:
        enc = (int(cfg["ENCODER_MATRIX_ROW"]), int(cfg["ENCODER_MATROX_COL"]))
    for i, k in enumerate(layout):
        r, c = k["matrix"]
        if (r, c) in seen:
            raise ValueError(f"matrix slot {r},{c} used twice")
        seen.add((r, c))
        if mask[r] >> c & 1:
            mux[r][c] = i + 1
        elif enc == (r, c):
            digital.append({"pin": cfg["ENCODER_SWITCH_PIN"], "key": i, "active_low": True})
        else:
            raise ValueError(f"key {i} at {r},{c} is neither magnetic nor the knob switch")
    analog = sum(1 for row in mux for x in row if x)
    if analog + len(digital) != n:
        raise ValueError("key count")
    # Every mask bit has a key in the layout (else a sensor is read for nothing)
    stray = [(r, c) for r in range(len(rows)) for c in range(ncols) if mask[r] >> c & 1 and not mux[r][c]]

    # Keymap
    km = vd / "keymaps" / "default" / "keymap.c"
    layer_names, layers = keymap_layers(km)
    order = soul_layer_order(layer_names)
    index = {name: i for i, name in enumerate(order)}
    unknown: set[str] = set()
    keymap = []
    for li, name in enumerate(order):
        keys = layers[name]
        if len(keys) != n:
            raise ValueError(f"layer {name}: {len(keys)} keys, layout {n}")
        base = name.endswith("BASE") or name == "BASE"
        keymap.append([soul_keycode(kc, index, names, base, unknown) for kc in keys])
    num_layers = max(4, len(keymap))
    if num_layers > 8:
        raise ValueError("more than 8 layers")
    while len(keymap) < num_layers:
        keymap.append(["KC_TRNS"] * n)

    # OS switch: QMK's dip switch is "active" when the pin is low
    os_pin = (j.get("dip_switch") or {}).get("pins", [None])[0]
    win_level = None
    if os_pin:
        m = re.search(r"default_layer_set\(1UL << \(active \? (\w+) : (\w+)\)\)", (kd / f"{kb}.c").read_text())
        if not m:
            raise ValueError("OS switch logic not recognised")
        low = layer_names[int(m.group(1))] if m.group(1).isdigit() else m.group(1)
        high = layer_names[int(m.group(2))] if m.group(2).isdigit() else m.group(2)
        if {low, high} != {"WIN_BASE", "MAC_BASE"}:
            raise ValueError(f"OS switch layers {low}/{high}")
        win_level = 0 if low == "WIN_BASE" else 1

    # Bootmagic key (Keychron: Esc; the Q0 HE names its own)
    bm = tuple(j.get("bootmagic", {}).get("matrix", [0, 0]))
    bootkey = next(i for i, k in enumerate(layout) if tuple(k["matrix"]) == bm)
    if any(d["key"] == bootkey for d in digital):
        raise ValueError("bootmagic key is the knob switch")

    pid = j["usb"]["pid"]
    vid = info["usb"]["vid"]
    sr = {"ds": cfg.get("HC164_DS", "B3"), "cp": cfg.get("HC164_CP", "B5"), "mr": cfg.get("HC164_MR", "D2"),
          "columns": ncols, "start_index": int(cfg.get("SHIFTER_START_INDEX", "0"))}
    return {
        "brand": brand, "kb": kb, "variant": v, "target": target_name(brand, kb, v),
        "model": model_name(brand, kb), "layout_name": layout_key, "vid": vid, "pid": pid,
        "rows": rows, "cols": ncols, "keys": n, "analog": analog, "digital": digital,
        "mux": mux, "sr": sr, "keymap": keymap, "num_layers": num_layers, "layer_order": order,
        "layout": layout_rows(layout), "cfg": cfg, "os_pin": os_pin, "win_level": win_level,
        "bootkey": bootkey, "unknown": sorted(unknown), "stray": stray,
    }


def frame_us(t: dict) -> int:
    """Estimated scan frame: per column the 40 us settle, one 68-cycle
    conversion per row at 9 MHz and about 3 us of interrupt and shift
    register work."""
    return round(t["cols"] * (40 + len(t["rows"]) * 68 / 9 + 3))


def config_h(t: dict, commit: str) -> str:
    cfg = t["cfg"]
    L = [
        "/*",
        f" * Soul on the {t['model']} {variant_name(t['variant']).upper()} ({t['vid']}:{t['pid'][2:]} stock).",
        " * Generated by tools/gen_keychron.py from Keychron's GPL QMK source",
        f" * ({SOURCE_URL}, commit {commit[:12]},",
        f" * keyboards/{t['brand']}/{t['kb']}/{t['variant']}). Do not edit; run the generator.",
        " *",
        " * This program is free software: you can redistribute it and/or modify it under",
        " * the terms of the GNU General Public License as published by the Free Software",
        " * Foundation, either version 3 of the License, or (at your option) any later",
        " * version. See <https://www.gnu.org/licenses/>.",
        " */",
        "",
        "#pragma once",
        "",
        "// Pins around the scan (src/hardware/stm32f401xx/keychron.c)",
        "#define KEYCHRON_HE 1",
    ]

    def pin(name: str, p: str | None, comment: str) -> None:
        if p:
            port, num = pin_c(p)
            L.append(f"// {comment}: {p}")
            L.append(f"#define KEYCHRON_{name}_PORT {port}")
            L.append(f"#define KEYCHRON_{name}_PIN {num}")

    pin("SENSOR_POWER", cfg.get("ANALOG_MATRIX_POWER_PIN"), "Hall sensor power")
    if "ANALOG_MATRIX_POWER_PIN" in cfg:
        L.append(f"#define KEYCHRON_SENSOR_POWER_LEVEL {int(cfg.get('ANALOG_MATRIX_POWER_ENABLE_LEVEL', '1'))}")
    pin("WAKE", cfg.get("ANALOG_MATRIX_WAKEUP_PIN"), "Sensor wake-up line (input, pulled up)")
    pin("RADIO_RESET", cfg.get("LKBT51_RESET_PIN"), "LKBT51 wireless module reset, held low")
    sdb = cfg.get("SNLED27351_SDB_PIN") or cfg.get("SN3734_SDB_PIN")
    pin("LED_SDB", sdb, "RGB driver shutdown, held low (no lighting)")
    pin("EEPROM_WP", cfg.get("EXTERNAL_EEPROM_WP_PIN"), "Calibration EEPROM write protect, pulled up")
    pin("USB_SENSE", cfg.get("USB_POWER_SENSE_PIN"), "USB power sense")
    if "USB_POWER_SENSE_PIN" in cfg:
        L.append(f"#define KEYCHRON_USB_SENSE_LEVEL {int(cfg.get('USB_POWER_CONNECTED_LEVEL', '0'))}")
    pin("BT_SWITCH", cfg.get("BT_MODE_SELECT_PIN"), "Mode switch, Bluetooth position")
    pin("P24G_SWITCH", cfg.get("P24G_MODE_SELECT_PIN"), "Mode switch, 2.4 GHz position")
    if t["os_pin"]:
        pin("OS_SWITCH", t["os_pin"], "Mac/Win switch")
        L.append(f"// Level of the Mac/Win switch pin on Windows (Soul layers 0/1; Mac 2/3)")
        L.append(f"#define KEYCHRON_OS_SWITCH_WIN_LEVEL {t['win_level']}")
    L += [
        "",
        "// Keychron's ADC timing (analog_matrix_scan.c, halconf.h): 40 us after each",
        "// column step, 56-cycle samples at APB2 / 8 = 9 MHz, one sample per row, the",
        "// first 5 frames dropped. ~85 us per column.",
        "#define ADC_SAMPLE_DELAY 40",
        "#define ADC_NUM_SAMPLE_CYCLES ADC_SAMPLETIME_56CYCLES",
        "#define ADC_CLOCK_PRESCALER ADC_CLOCK_SYNC_PCLK_DIV8",
        "#define ADC_OVERSAMPLE 1",
        "#define ADC_SKIP_FIRST_FRAMES 5",
        "",
        "// 3.0: at every start the keyboard tries shorter settle times (us, with 28-cycle",
        "// samples at 18 MHz) and keeps the first that reads every key exactly as",
        "// Keychron's own times do; it goes on checking while it plays",
        "// (src/hardware/stm32f405xx/analog_quick.h)",
        "#define ADC_QUICK_SETTLE {12, 20, 30, 40}",
        "// The noise floor, the Rapid Trigger guard and quiet keys (src/matrix.c), and",
        "// the key filter for the time of such a scan",
        "#define MATRIX_NOISE_FLOOR 1",
        "#define MATRIX_RT_GUARD 5",
        "#if !defined(MATRIX_NO_QUIET_KEYS)",
        "#define MATRIX_QUIET_KEYS 1",
        "#endif",
        "#define MATRIX_CHANGE_HOOK 1",
        *live_lines(t),
        "#define MATRIX_FILTER2                                                         \\",
        "  (ADC_MUX_SHIFT_COLUMNS * (14 + ADC_NUM_MUX_INPUTS * 40 / 18))",
        "#define MATRIX_BOTTOM_OUT_SETTLE_FRAMES 12",
        "",
        "// Travel from Keychron's polynomial (fw/tools/distance_lut_keychron.py)",
        '#define DISTANCE_LUT_HEADER "distance_lut_keychron.h"',
        "",
        f"// Bootmagic: hold key {t['bootkey']} (Keychron's reset key) while plugging in -> the",
        "// chip's ROM DFU (0483:DF11). The reset button under the spacebar works too.",
        f"#define BOOTMAGIC_KEY {t['bootkey']}",
        "#define BOOTMAGIC_REL_MARGIN 400",
        "#define BOOTMAGIC_MIN_ADC 0",
        "",
        f"// {4} profiles x {t['num_layers']} layers. The last 4 KB of the 16 KB settings",
        "// space holds the Soul settings.",
        "#define DEFAULT_ACTIVE_PROFILES 4",
        f"#define DEFAULT_ACTIVE_LAYERS {t['num_layers']}",
        "#define SOUL_SETTINGS_OFFSET 12288",
        "// No room on the stack for a settings migration (two copies of the",
        "// settings): a settings layout from another Soul version is reset",
        "#define EECONFIG_NO_MIGRATION 1",
        "",
        "// Out of the box every key has Rapid Trigger and Intent Trigger on, and Key",
        "// Print is ready (as on the Soul 68 HE)",
        "#define DEFAULT_RT_DOWN 11",
        "#define DEFAULT_RT_UP 11",
        "#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT | SOUL_KEY_PRINT)",
        "",
    ]
    return "\n".join(L)


# "Always reading" (3.1): the Q0's five columns are read in 140 us as it is.
NO_LIVE = {"keychron-q0he-encoder": "five columns are read in 140 us as it is"}


# Boards with too little RAM for it unless the default profile shares its memory
SCRATCH_NOISE = ("keychron-q6he-ansi", "keychron-q6he-iso", "keychron-q6he-jis")


def live_lines(t: dict) -> list[str]:
    if t["target"] in NO_LIVE:
        return [f"// (not \"always reading\", MATRIX_LIVE: {NO_LIVE[t['target']]})"]
    scratch = [
        "// (Short of RAM: the default profile, only needed while one is reset, is made",
        "// in the memory of the measured noise, src/eeconfig.c)",
        "#define EECONFIG_SCRATCH_NOISE 1",
    ] if t["target"] in SCRATCH_NOISE else []
    return scratch + [
        "// \"Always reading\" (3.1): a key that moves or is held is read again between",
        "// the columns, with the whole settle time (analog_quick.h), as on the MAD68 HE",
        "// Limited (its config.h says why these numbers)",
        "#define MATRIX_LIVE 1",
        "#define MATRIX_LIVE_SWITCH 1",
        "#if !defined(MATRIX_LIVE_EVERY_MOVING)",
        "#define MATRIX_LIVE_EVERY_MOVING 3",
        "#define MATRIX_LIVE_EVERY_HELD 8",
        "#endif",
        "#define MATRIX_LIVE_TURN_US 10",
        "#define MATRIX_RT_GUARD_SLOW 6",
    ]


def speed_defines(t: dict) -> dict:
    slow = frame_us(t) >= 600
    d: dict = {"SOUL_SPEED_WINDOW": 4} if slow else {}
    if t["target"] not in NO_LIVE:
        d["SOUL_SPEED_MIN_DT_US"] = "350u" if slow else "290u"
    return d


def keyboard_json(t: dict, commit: str) -> dict:
    sr = t["sr"]
    analog: dict = {
        "invert_adc": True,
        "mux": {"input": t["rows"], "matrix": t["mux"], "shift_register": sr},
    }
    if t["digital"]:
        analog["digital"] = {"keys": t["digital"], "rest": DIGITAL_REST, "pressed": DIGITAL_PRESSED}
    var = variant_name(t["variant"])
    name = f"{t['model']} {var.upper()} (Soul)" if var in ("ansi", "iso", "jis") else f"{t['model']} (Soul)"
    # The USB product string buffer holds 31 characters
    assert len(name) <= 31, name
    return {
        "name": name,
        "manufacturer": "Soul",
        "maintainer": "soul",
        "usb": {"vid": "0x1209", "pid": "0x0001", "port": "fs"},
        "keyboard": {"num_profiles": 4, "num_layers": t["num_layers"], "num_keys": t["keys"],
                     "num_advanced_keys": 32, "num_macro_nodes": 128},
        "wear_leveling": {"virtual_size": 16384, "write_log_size": 65536},
        "hardware": {"hse_value": 16000000, "driver": "stm32f401xx", "chip": "stm32f401xc",
                     "sysclk": 72000000},
        "analog": analog,
        "calibration": {"initial_rest_value": 4095, "initial_bottom_out_threshold": 800},
        "layout": {"keymap": t["layout"]},
        "keymap": t["keymap"],
        "actuation": {"actuation_point": 116},
        "_soul": {
            "keychron": {
                "model": t["model"], "variant": variant_name(t["variant"]), "stock_usb": [t["vid"], t["pid"]],
                "source": f"{SOURCE_URL}/tree/{commit}/keyboards/{t['brand']}/{t['kb']}/{t['variant']}",
                "layout": t["layout_name"], "soul_layers": t["layer_order"],
            },
            # Same speeds in less RAM when frames are 0.5 ms or longer
            # (core/soul_core.h SOUL_SPEED_WINDOW): every board but the Q0
            # (with "always reading" samples come faster than frames: those four
            # still have to span about the 1.5 ms the speed is taken over; and no
            # reading of the quick scan itself, 360 us or more, is left out)
            "defines": speed_defines(t),
            "pins_verified": False,
            "pins_source": f"Keychron GPL QMK source, commit {commit}; not run on a keyboard",
        },
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--qmk", type=Path, required=True, help="Keychron qmk_firmware checkout")
    ap.add_argument("--out", type=Path, default=KEYBOARDS)
    ap.add_argument("--any-commit", action="store_true", help="accept a checkout other than the pinned one")
    ap.add_argument("--check", action="store_true", help="check only, write nothing")
    args = ap.parse_args()
    qmk = args.qmk.resolve()
    commit = subprocess.run(["git", "-C", str(qmk), "rev-parse", "HEAD"], capture_output=True, text=True,
                            check=True).stdout.strip()
    if commit != PINNED_COMMIT and not args.any_commit:
        sys.exit(f"checkout is at {commit}, the generator is pinned to {PINNED_COMMIT} (--any-commit to override)")

    names = soul_names()
    targets = []
    bad = 0
    for brand in ("keychron", "lemokey"):
        base = qmk / "keyboards" / brand
        for kb in sorted(x for x in os.listdir(base) if x.endswith("_he")):
            for v in sorted(os.listdir(base / kb)):
                if not (base / kb / v / "keyboard.json").exists():
                    continue
                try:
                    t = build_variant(qmk, brand, kb, v, names)
                except Exception as e:  # noqa: BLE001 (report every variant)
                    print(f"FAIL {brand}/{kb}/{v}: {e}")
                    bad += 1
                    continue
                targets.append(t)
                note = []
                if t["unknown"]:
                    note.append(f"unmapped {','.join(t['unknown'])}")
                if t["stray"]:
                    note.append(f"mask bits without a key {t['stray']}")
                print(f"ok   {t['target']:34} {t['pid']}  {len(t['rows'])}x{t['cols']:<2} keys {t['keys']:3} "
                      f"(digital {len(t['digital'])}) layers {t['num_layers']} start {t['sr']['start_index']} "
                      f"{' '.join(note)}")
    print(f"{len(targets)} variants, {bad} failed")
    if bad:
        sys.exit(1)
    if args.check:
        return
    manifest = {"source": SOURCE_URL, "commit": commit, "targets": []}
    for t in targets:
        d = args.out / t["target"]
        d.mkdir(parents=True, exist_ok=True)
        (d / "keyboard.json").write_text(json.dumps(keyboard_json(t, commit), indent=2) + "\n")
        (d / "config.h").write_text(config_h(t, commit))
        manifest["targets"].append({
            "target": t["target"], "model": t["model"], "variant": variant_name(t["variant"]),
            "vid": t["vid"], "pid": t["pid"], "keys": t["keys"], "rows": len(t["rows"]), "cols": t["cols"],
            "bootmagic_key": t["bootkey"], "frame_us_estimate": frame_us(t),
        })
    (ROOT / "tools" / "keychron_targets.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"wrote {len(targets)} targets under {args.out}")


if __name__ == "__main__":
    main()

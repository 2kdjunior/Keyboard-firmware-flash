/*
 * Soul AT32 HE: one build for any Artery AT32F405 Hall effect keyboard
 * (RongYuan RY5088 boards, MadLions V2, ...). See include/soul_at32.h.
 *
 * Nothing board-specific is compiled in. The scan, key order, default keymap
 * and Esc / Caps / WASD keys come from the wiring block the Soul HE key
 * finder writes on the keyboard. Without a block the keyboard still comes up
 * on USB (scanning nothing) so the key finder can run.
 *
 * Installed and removed through the chip's own ROM recovery mode (BOOT pad
 * held at plug-in, USB 2E3C:DF11), which no firmware can overwrite. Holding
 * Esc at plug-in, or the program's "update mode" button, jumps back to it.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

#define SOUL_AT32_UNIVERSAL 1
// Short of flash (86 KB): the 2.10 extras that cost the most are left out
// (writes waiting in RAM while playing, the Lowest point save spread over
// scans, rest tracking paused under a hovering finger, the Mac mode release
// fix). The chatter, shallow-hold and USB re-send fixes stay in.
#define SOUL_LEAN 1
#include "soul_at32.h"

// The USB port is chosen at power-up (board.c): the build has the high-speed
// descriptors, and full speed is used when the board is wired that way
#define BOARD_TUD_RHPORT (board_usb_rhport())

#define DEFAULT_ACTIVE_PROFILES 4
#define DEFAULT_ACTIVE_LAYERS 4

// Bootmagic: hold Esc while plugging in -> the chip's recovery mode
#define BOOTMAGIC_KEY (sa_key(0))
#define BOOTMAGIC_REL_MARGIN 400
#define BOOTMAGIC_MIN_ADC 0

#define SOUL_SETTINGS_OFFSET 12288
// No room for the main-loop speed counters (STATS 0xB3 is refused): this
// build has almost no flash left (2.10)
#define SOUL_STATS 0
// No room for live learning (2.10, include/soul_live.h): no lock, trim,
// menu keys or command 0xB5 on this build
#define SOUL_LIVE 0
// No room for the 8-byte boot-protocol keyboard report (2.10, src/hid.c):
// this build is at its flash limit
#define HID_BOOT_REPORT 0

// Sensors read through the key finder's wiring can be noisier than the
// settings expect (Attack Shark X68 HE: phantom W / D holds with settings
// made on a MAD68, docs/CHANGES-2.15.md "phantom holds"). matrix.c: a reading
// within twice the noise band each key showed at calibration (or 1.2 x the
// noise measured since), plus this many counts, is at rest
#define MATRIX_NOISE_FLOOR 2
// A key held at plug-in is told by its own rest reading from the finder
// (analog_rest_hint), not by the median of all keys
#define ANALOG_HAS_REST_HINT 1

// The program can read the chip (flash, option bytes, IDs) to keep a copy
#define BOARD_HAS_READ_MEMORY

#define DEFAULT_RT_DOWN 11
#define DEFAULT_RT_UP 11
#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT | SOUL_KEY_PRINT)

#if defined(SOUL_LIGHT)
// Lighting (the RongYuan and MadLions V2 updater builds; build.py
// _soul.light_page): the LED count, places, key LEDs and the brightness
// ceiling come from the light block the Soul HE program saves on the
// keyboard (include/soul_light.h). Without one every LED stays dark.
#include "soul_light.h"
#define RGB_RUNTIME_LAYOUT 1
#define RGB_NUM_LEDS SL_MAX_LEDS
#define RGB_MATRIX_ROWS SL_MATRIX_ROWS
#define RGB_MATRIX_COLS SL_MATRIX_COLS
#define RGB_MAX_BRIGHTNESS (sl_rt_max)
#define RGB_CAPS_LOCK_KEY (sa_key(1))
#define RGB_DEFAULT_EFFECT RGB_EFFECT_RAINBOW_PINWHEELS
#define RGB_DEFAULT_HUE 0
#define RGB_DEFAULT_SAT 255
#define RGB_DEFAULT_VAL 210
#define RGB_DEFAULT_SPEED 70
// The LED current pulls every sensor's supply: every reading loses the
// median movement of the keys at rest (matrix.c), at most this many counts
// (keys further off their rest are not counted)
#define MATRIX_COMMON_MODE 120
// The lighting settings sit after the rest (eeconfig.h): settings saved by
// a build without lighting keep their place
#define EECONFIG_RGB_AT_END 1
// Soul AT32 settings have only ever had this version (the migrations
// describe older layouts with the lighting in the middle)
#define EECONFIG_NO_MIGRATION 1
#endif

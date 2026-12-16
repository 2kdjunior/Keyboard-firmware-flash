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
// The lighting settings sit after the rest (eeconfig.h): settings saved by
// a build without lighting keep their place
#define EECONFIG_RGB_AT_END 1
// Soul AT32 settings have only ever had this version (the migrations
// describe older layouts with the lighting in the middle)
#define EECONFIG_NO_MIGRATION 1
#endif

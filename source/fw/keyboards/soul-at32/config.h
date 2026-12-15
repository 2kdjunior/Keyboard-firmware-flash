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

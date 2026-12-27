/*
 * Soul CH58x HE: one build for RongYuan Hall effect keyboards on a WCH CH584
 * (marked "RY6602"), sent through RongYuan's own boot (docs/CH58X.md). The
 * same universal design as Soul AT32 HE: soul_at32.c is compiled unchanged
 * on top of a CH58x chip layer (fw/src/hardware/ch58x/soul_ch58x_hw.c), so
 * the Soul HE key finder works the same.
 *
 * RESEARCH: built and checked in the emulator only, never run on a keyboard.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

#define SOUL_AT32_UNIVERSAL 1
#include "soul_at32.h"

// Full-speed USB only (PB10 / PB11)
#define BOARD_TUD_RHPORT 0

// 96 KB RAM: 110 keys, 4 profiles, 12 KB of settings (keyboard.json), as
// soul-ch32v-96k
#define DEFAULT_ACTIVE_PROFILES 4
#define DEFAULT_ACTIVE_LAYERS 4
#define SOUL_SETTINGS_OFFSET 12288

// As Soul AT32 HE (fw/keyboards/soul-at32/config.h)
#define MATRIX_NOISE_FLOOR 2
#define ANALOG_HAS_REST_HINT 1

// The program can read the chip (flash, IDs): the PC side reads Soul's own
// pages back to carry them into the next image
#define BOARD_HAS_READ_MEMORY

#define DEFAULT_RT_DOWN 11
#define DEFAULT_RT_UP 11
#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT | SOUL_KEY_PRINT)

// 3.0: the Rapid Trigger guard, quiet keys and key filter 2 of the other
// universal builds. (The scan itself still waits for each reading: this chip
// has one ADC without a sequence of inputs.)
// The keys are worked on while the next ones settle
#define SA_SETTLE_WORK 1
// Keys that move or are held are read between the columns ("always reading",
// soul_walk_live.h), and a change goes out in the middle of the scan
#define SA_WALK_LIVE 1
#include "soul_chain_config.h"

/*
 * Soul N32G HE: one build for a Nations N32G43x Hall effect keyboard behind
 * the MCHOSE Ace 60's bootloader (USB 41E4:2101 under its stock firmware,
 * update mode 41E4:2102 with Fn + Esc at plug-in). See docs/MCHOSE.md.
 *
 * The same universal key finder and wiring blocks as Soul AT32
 * (src/soul_at32.c, built unchanged, include/soul_at32.h): nothing about the
 * board is compiled in. The N32G43x chip layer (src/hardware/n32g43x)
 * answers the finder in Soul AT32's pin numbers (soul_n32g_hw.c).
 *
 * Sized for 32 KB of RAM: up to 61 keys, one profile, two layers, no key
 * print recording (SOUL_KP_KEYS 1, core/soul_core.h). Runs from 0x08004000.
 * The program's "update mode" button (or two watchdog resets in a row, or a
 * crash) erases this program's first page, so the maker's bootloader stays
 * in update mode. No Esc-at-plug-in shortcut here: MCHOSE's own Fn + Esc
 * does that job.
 *
 * NOT tried on a keyboard: built and checked in the emulator only.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

#define SOUL_AT32_UNIVERSAL 1
#define SOUL_N32G 1
// 32 KB of RAM: the lean build, as the generic Soul AT32 one (no Echo
// Guard and no 2.10 extras)
#define SOUL_LEAN 1
// Scan plan: 816 places at most (8 KB, shared with the key finder): 32 KB of RAM
#define SA_MAX_SITES 816
#include "soul_at32.h"

#define BOARD_TUD_MAX_SPEED OPT_MODE_FULL_SPEED

#define DEFAULT_ACTIVE_PROFILES 1
#define DEFAULT_ACTIVE_LAYERS 2

#define SOUL_SETTINGS_OFFSET 1024

// The same noise handling as Soul AT32 (keyboards/soul-at32/config.h)
#define MATRIX_NOISE_FLOOR 2
#define ANALOG_HAS_REST_HINT 1

#define DEFAULT_RT_DOWN 11
#define DEFAULT_RT_UP 11
#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT)

// 3.0 / 3.1: the scan runs by itself, with always reading, quiet keys, the
// Rapid Trigger guard and key filter 2, as in the movable N32G43x build
#define SA_CHAIN 1
#define SA_VISITS_LEAN 1
#define SA_RAM_SHARED 1 // (32 KB: src/soul_at32.c)
#define SA_CHAIN_LIVE 1
#include "soul_chain_config.h"

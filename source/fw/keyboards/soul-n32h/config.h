/*
 * Soul N32H HE: one build for Nations N32H48x Hall effect keyboards behind
 * the maker's own bootloader: the Luminkey Magger60 HE (19F5:FB49), the
 * MCHOSE Ace 68 Turbo 8K (3837:3028) and, research only, MCHOSE's other N32H
 * boards. See docs/NATIONS.md.
 *
 * The same universal key finder and wiring blocks as Soul AT32
 * (src/soul_at32.c, built unchanged, include/soul_at32.h): nothing about the
 * board is compiled in. The N32H48x chip layer (src/hardware/n32h48x)
 * answers the finder in Soul AT32's pin numbers and turns them into N32H48x
 * pins and ADC inputs with fixed tables (soul_n32h_hw.c; app/nations.mjs
 * shows the real names).
 *
 * Installed at 0x08008000 through the maker's own updater (no case
 * opening). Holding Esc at plug-in, the program's "update mode" button, a
 * fault, a damaged image, a watchdog reset or three starts in a row that
 * never reach a PC all go back to that updater (src/hardware/n32h48x/
 * startup.c).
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
#define SOUL_N32H 1
#include "soul_at32.h"

// One USB device: the high-speed core with its own PHY (8 kHz needs high
// speed)
#define BOARD_TUD_RHPORT 0
#define BOARD_TUD_MAX_SPEED OPT_MODE_HIGH_SPEED

#define DEFAULT_ACTIVE_PROFILES 4
#define DEFAULT_ACTIVE_LAYERS 4

// Bootmagic: hold Esc while plugging in -> the maker's updater
#define BOOTMAGIC_KEY (sa_key(0))
#define BOOTMAGIC_REL_MARGIN 400
#define BOOTMAGIC_MIN_ADC 0

#define SOUL_SETTINGS_OFFSET 12288

// The same noise handling as Soul AT32 (keyboards/soul-at32/config.h)
#define MATRIX_NOISE_FLOOR 2
#define ANALOG_HAS_REST_HINT 1

// The program can read the chip (the whole flash, the unique ID)
#define BOARD_HAS_READ_MEMORY

#define DEFAULT_RT_DOWN 11
#define DEFAULT_RT_UP 11
#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT | SOUL_KEY_PRINT)

// Failed starts in a row before the maker's updater (src/soul_rescue.c)
#define SOUL_RESCUE_MAX_FAILED 3

// 3.0: the scan runs by itself (SysTick, four ADCs at the same time;
// soul_n32h_hw.c)
#define SA_CHAIN 1
#include "soul_chain_config.h"

// "Always reading" (round 9, src/matrix.c "Live read"): a key that moves or is
// held is read again between the addresses of the scan. A live reading takes as
// long as an address, so with keys only held there is one in eight addresses:
// the other keys come round about 12 % later, not 40. The live readings are
// compared with the scan's own while you play (sa_live_agree): if they don't
// agree there are none until the next power-up. No lights here that could pull
// at the sensors, so nothing is taken off the readings (MATRIX_COMMON_MODE)
#define MATRIX_LIVE 1
#define MATRIX_REPORT_FIRST 1
#define MATRIX_LIVE_POLL 1
#define SA_LIVE_CHECK 1
#if !defined(SA_LIVE_GAP_MOVING)
#define SA_LIVE_GAP_MOVING 2
#define SA_LIVE_GAP_HELD 8
#endif
// As the other boards whose live keys are read this far apart
// (keyboards/soul-at32-ry)
#define MATRIX_RT_GUARD_SLOW 6

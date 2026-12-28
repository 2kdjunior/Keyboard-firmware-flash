/*
 * The movable Soul for Nations N32G43x: any keyboard, any start
 * address (docs/ANY-CHIP.md, include/soul_any.h, src/hardware/any_n32g43x). The
 * key finder learns the wiring on the keyboard.
 *
 * 32 KB of RAM: the lean build, 61 keys, one profile, two layers, no key
 * prints.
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
#define SOUL_LEAN 1
#define SA_MAX_SITES 816
#include "soul_at32.h"
#include "soul_vendor.h"
#define SOUL_ANY_ERASED 0xFFFFFFFFu
#include "soul_any.h"
#define SOUL_ANY_CHIP SOUL_ANY_CHIP_N32G43X
#if !defined(SOUL_RESCUE_MAX_FAILED)
#define SOUL_RESCUE_MAX_FAILED 3
#endif

#define DEFAULT_ACTIVE_PROFILES 1
#define DEFAULT_ACTIVE_LAYERS 2

// Esc held while plugging in -> the maker's updater
#define BOOTMAGIC_KEY (sa_key(0))
#define BOOTMAGIC_REL_MARGIN 400
#define BOOTMAGIC_MIN_ADC 0

#define SOUL_SETTINGS_OFFSET 1024

// The same noise handling as Soul AT32 (keyboards/soul-at32/config.h)
#define MATRIX_NOISE_FLOOR 2
#define ANALOG_HAS_REST_HINT 1

#define BOARD_HAS_READ_MEMORY

#define DEFAULT_RT_DOWN 11
#define DEFAULT_RT_UP 11
#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT)

// 3.2: the scan runs by itself (SysTick, the ADC, DMA; soul_any_n32g43x_hw.c),
// and the keys that move or are held are read between its addresses
// (src/matrix.c "Live read")
#define SA_CHAIN 1
#define SA_VISITS_LEAN 1
#define SA_RAM_SHARED 1 // (32 KB: src/soul_at32.c)
#if !defined(MATRIX_NO_QUIET_KEYS) // (the small image)
#define SA_CHAIN_LIVE 1
#endif
#include "soul_chain_config.h"

/*
 * Nations N32H48x board definitions (docs/NATIONS.md).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

// Only the universal key finder build runs on the N32H48x: the scan and the
// analog API come from src/soul_at32.c (keyboards/soul-n32h)
#if !defined(SOUL_AT32_UNIVERSAL)
#error "n32h48x: only the universal build (keyboards/soul-n32h) exists for this chip"
#endif

// ADC resolution in bits, set by `scripts/make.py`
#if ADC_RESOLUTION != 12
#error "Unsupported ADC resolution"
#endif

// What soul_image.vendor says for this build (include/soul_vendor.h): kept
// apart from the AT32 makers' numbers, this is a different chip
#define SOUL_VENDOR_N32H 0x20u

// The flash under Soul's settings. The N32H48x flash programs 8 bytes at a
// time, once per erase (it keeps an error-correcting code for each 8 bytes).
// The wear-leveling code writes single 4-byte words, so src/hardware/
// n32h48x/flash.c stores each 4-byte word of the settings area in an 8-byte
// unit of its own: the settings area the rest of Soul sees (WL_BASE_ADDRESS
// .. FLASH_SIZE, "logical") is backed by twice as much flash right below
// FLASH_SIZE ("physical", N32H_WL_PHYS_BASE). The linker script reserves it.
#define N32H_WL_LOGICAL_SIZE (FLASH_SIZE - WL_BASE_ADDRESS)
#define N32H_WL_PHYS_BASE (FLASH_SIZE - 2u * N32H_WL_LOGICAL_SIZE)

// What the universal builds' scan gives the matrix
#include "hardware/sa_chain_def.h"

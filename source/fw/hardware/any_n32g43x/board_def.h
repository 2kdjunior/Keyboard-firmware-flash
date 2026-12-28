/*
 * The movable Soul for Nations N32G43x (docs/ANY-CHIP.md): Cortex-M4F at
 * 96 MHz, 128 KB of flash in 2 KB pages, 32 KB of RAM, full-speed USB with
 * its own pull-up. Nations' device header only, registers by hand.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#if ADC_RESOLUTION != 12
#error "Unsupported ADC resolution"
#endif

// What the universal builds' scan gives the matrix
#include "hardware/sa_chain_def.h"

#define BOARD_TUD_RHPORT 0
#define BOARD_TUD_MAX_SPEED OPT_MODE_FULL_SPEED

// The settings are a few pages found at run time (soul_any_cfg.pages, after
// the two wiring pages): the wear-leveling code sees a flash of its own
#define FLASH_SIZE 10240u
#define WL_BASE_ADDRESS 0u
#define FLASH_NUM_SECTORS 5u

/*
 * The movable Soul for STM32F4-class chips (docs/ANY-CHIP.md): STM32F405 /
 * F407 / F415 / F417, Geehy APM32F405 / F407 (168 MHz) and STM32F401 / F411
 * (84 MHz). Register-level on ST's CMSIS device header (Apache-2.0).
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

#if !defined(__ASSEMBLER__)
#include <stdint.h>
// The USB core is picked at start-up: 0 OTG_FS (PA11 / PA12), 1 OTG_HS with
// its full-speed PHY (PB14 / PB15; not on the F401 / F411)
uint8_t board_usb_rhport(void);
#endif
#define BOARD_TUD_RHPORT board_usb_rhport()
#define BOARD_TUD_MAX_SPEED OPT_MODE_FULL_SPEED

// The settings are one whole flash sector somewhere behind the program
// (soul_any_cfg.pages): the wear-leveling code sees it as a flash of its own
#define FLASH_SIZE 65536u
#define WL_BASE_ADDRESS 0u
#define FLASH_NUM_SECTORS 1u

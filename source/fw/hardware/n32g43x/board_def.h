/*
 * Nations N32G43x board definitions (N32G432 / N32G435: Cortex-M4F at up to
 * 108 MHz, 128 KB flash in 2 KB pages, 32 KB SRAM, a full-speed USB device).
 * The MCHOSE Ace 60 runs one (backaround/ace60-re, MIT). See docs/MCHOSE.md.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details.
 *
 * You should have received a copy of the GNU General Public License along with
 * this program. If not, see <https://www.gnu.org/licenses/>.
 */

#pragma once

// Only the universal key finder build runs on the N32G43x: the scan and the
// analog API come from src/soul_at32.c (keyboards/soul-n32g)
#if !defined(SOUL_AT32_UNIVERSAL)
#error "n32g43x: only the universal build (keyboards/soul-n32g) exists for this chip"
#endif

#if ADC_RESOLUTION != 12
#error "Unsupported ADC resolution"
#endif

// USB device (FSDEV core, full speed only), TinyUSB port 0
#define BOARD_TUD_RHPORT 0

//--------------------------------------------------------------------+
// Flash map (all offsets from 0x08000000)
//--------------------------------------------------------------------+

#define N32G_FLASH_BASE 0x08000000u
// The maker's bootloader: 0x08000000-0x08003FFF on the MCHOSE Ace 60 (its
// app starts at 0x08004000: HallJoy's survey of the stock image). Never
// erased or written by this firmware.
#if !defined(N32G_APP_OFFSET)
#define N32G_APP_OFFSET 0x4000u
#endif
#define N32G_PAGE_SIZE 2048u

//--------------------------------------------------------------------+
// Watchdog and safety net
//--------------------------------------------------------------------+

// IWDG timeout. MCHOSE's sister bootloader (Luminkey Magger60, same update
// protocol) starts the IWDG at about 2 s before the app runs and it cannot
// be stopped, so the start-up code feeds it from its first instruction.
#if !defined(BOARD_WATCHDOG_MS)
#define BOARD_WATCHDOG_MS 2000
#endif

// Watchdog resets in a row (Soul hung) after which the next start goes back
// to the maker's update mode
#if !defined(BOARD_RESCUE_MAX_WATCHDOG)
#define BOARD_RESCUE_MAX_WATCHDOG 2
#endif

// COMMAND_READ_MEMORY: the maker's bootloader, the maker's settings pages
// and the chip IDs can be read (backed up) by the program
#define BOARD_HAS_READ_MEMORY

// What the universal builds' scan gives the matrix
#include "hardware/sa_chain_def.h"

/*
 * Soul N32H48x: what the chip-layer files share (src/hardware/n32h48x).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

// Soul's own flash (linker script): the wiring block page, the SOULWIRE page
// and the settings (doubled, see board_def.h) up to the end of flash. All
// 8 KB sectors, all past what any stock image of these boards uses
// (app/nations.mjs checks the stock read-back is erased there).
extern const uint8_t _sa_page[];
extern const uint8_t _sw_page[];
#define N32H_OWN_FIRST ((uint32_t)_sa_page)
#define N32H_OWN_END (N32H_FLASH_BASE + FLASH_SIZE)

// Physical flash, 8 KB sectors and 8-byte units. Each refuses every address
// but Soul's own sectors; n32h_flash_*_maker the two maker sectors Soul may
// touch (the update flag sector, and as the last way out the app-ID sector).
bool n32h_flash_erase_sector(uint32_t addr);
bool n32h_flash_program(uint32_t addr, const void *data, uint32_t len);
// Byte 0 bit 0 of the 0x0802C000 sector set, the rest of the sector kept
bool n32h_flash_set_boot_flag(void);
// The last way out when the flag will not take: the app-ID sector erased, so
// the bootloader starts no app (it is part of Soul's own image; the PC
// writes it again with the next image)
bool n32h_flash_erase_app_id(void);

// The rescue (src/hardware/n32h48x/startup.c)
void n32h_rescue_start(void); // first thing in board_init
void n32h_rescue_task(void);  // every board_task
// Leave for the maker's updater; keep_settings false also erases Soul's
// own pages. Never returns.
__attribute__((noreturn)) void n32h_leave(bool keep_settings);

// The app-ID word of this keyboard (0x08028000): which board this is
uint32_t n32h_app_id(void);
bool n32h_is_magger60(void);
bool n32h_is_turbo8k(void); // MCHOSE Ace 68 Turbo 8K

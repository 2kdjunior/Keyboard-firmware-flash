/*
 * Soul BY HE (research): Bytech "BY" boards behind the BY bootloader
 * (include/soul_bytech.h, docs/BYTECH.md).
 *
 * No pin map is compiled in (SOUL_NO_BOARD, keyboard.json _soul.defines):
 * the public stock excerpt gives the analog pins and the SPI flash but not
 * which sensor is which key, and pins are never guessed into an image. This
 * build boots, enumerates, keeps its safety net and answers the BY
 * "enter update mode" frame (7F AA 55), and nothing else.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

// Safety net (src/hardware/stm32f405xx/board.c with include/soul_bytech.h):
// a crash, a watchdog reset after our own start, 2 starts in a row without
// USB set up, or no USB set-up within 10 s of a start -> back to the BY
// updater (trailer tag zeroed, reset), where the stock file goes back on with
// the maker's tool. After the first USB set-up there is no time limit.
#define BOARD_RESCUE_ON_WATCHDOG 1
#define BOARD_RESCUE_NO_USB_MS 10000

// Nothing in this firmware can write the bootloader sectors
#define BOARD_NO_BOOTLOADER_INSTALL 1

#define DEFAULT_ACTIVE_PROFILES 4
#define DEFAULT_ACTIVE_LAYERS 4
#define MIGRATION_OLD_NUM_PROFILES 4
#define MIGRATION_OLD_NUM_LAYERS 4
#define MIGRATION_OLD_NUM_ADVANCED_KEYS 32
#define MIGRATION_OLD_NUM_MACRO_NODES 128

#define SOUL_SETTINGS_OFFSET 12288

#define DEFAULT_RT_DOWN 11
#define DEFAULT_RT_UP 11
#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT | SOUL_KEY_PRINT)

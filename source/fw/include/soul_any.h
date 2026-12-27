/*
 * Soul for (almost) any chip: one image per chip that can be put at any start
 * address (docs/ANY-CHIP.md).
 *
 * The PC side (app/anyfw.mjs soulFor) moves the image: it adds the difference
 * of the start address and of the settings address to the words build.py
 * listed, fills in the block below and works out the image CRC again. The
 * block holds what the firmware cannot know by itself: the maker's own way
 * back into its updater, read out of the stock firmware (app/bootentry.mjs).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

#define SOUL_ANY_MAGIC0 0x4C554F53u // "SOUL"
#define SOUL_ANY_MAGIC1 0x31594E41u // "ANY1"

// How to get into the maker's updater (app/bootentry.mjs, same numbers).
// All are followed by a system reset.
#define SOUL_WAY_NONE 0u   // a plain reset
#define SOUL_WAY_RAM 1u    // write value to a RAM word
#define SOUL_WAY_BACKUP 2u // the same to a backup (battery domain) register
#define SOUL_WAY_FLASH 3u  // program value into an erased flash word
#define SOUL_WAY_ERASE 4u  // erase the flash page at addr
#define SOUL_WAY_JUMP 5u   // start the program at addr (the chip's ROM loader)
                           // right after the reset, before anything is set up
#define SOUL_WAY_SELF 6u   // erase Soul's own first page: the maker's
                           // bootloader then finds no program. One way: only
                           // set when the owner chose it.
#define SOUL_WAY_KIND(k) ((k) & 0xFFu)
#define SOUL_WAY_WIDTH(k) (((k) >> 8) & 0xFFu) // 1, 2 or 4 bytes (0 = 4)

typedef struct {
  uint32_t kind;
  uint32_t addr;
  uint32_t value;
} soul_any_way_t;

#define SOUL_ANY_WAYS 3

typedef struct {
  uint32_t magic[2];
  uint32_t size;      // of this block
  uint32_t chip;      // SOUL_ANY_CHIP
  const void *app;    // the vector table (moved with the image)
  uint32_t pages;     // Soul's own pages, first address
  uint32_t pages_end; // and end
  uint32_t hse_hz;    // the board's crystal when the PC knows it, 0: measure
  uint32_t usb_port;  // SA_USB_FS / SA_USB_HS when the PC knows it, 0: try both
  uint32_t reserved;  // GD32F303: the USB pull-up pin when known (its board.c)
  // done in this order, then a reset
  soul_any_way_t way[SOUL_ANY_WAYS];
} soul_any_cfg_t;

// Read through a volatile pointer: the values are filled in after the build
extern const soul_any_cfg_t soul_any_cfg;
#define SOUL_ANY_CFG ((const volatile soul_any_cfg_t *)&soul_any_cfg)

#if defined(SOUL_ANY)
#define SOUL_ANY_CHIP_AT32F405 1u
#define SOUL_ANY_CHIP_F405 2u     // STM32F405/407/415/417, APM32F405/407
#define SOUL_ANY_CHIP_F401 3u     // STM32F401 / F411
#define SOUL_ANY_CHIP_GD32F303 4u // GD32F303 (USBD), GD32F30x
#define SOUL_ANY_CHIP_N32G43X 5u
#define SOUL_ANY_CHIP_N32H48X 6u
#define SOUL_ANY_CHIP_M480 7u

// Do the ways (interrupts are off; needs nothing in RAM), up to but not
// including the reset. Never writes flash below the image unless the word is
// erased, never erases a page below the image that holds anything else.
void soul_any_way_out(void);
// The address of a JUMP way, 0: none. The chip's start-up code goes there when
// the start before asked for the updater
uint32_t soul_any_way_rom(void);
// A request word in RAM that the maker's updater did not clear is cleared
// (first thing at a start, before RAM is set up)
void soul_any_way_clear(void);

// --- What a chip provides (src/hardware/<chip>) ---
uint32_t any_hw_page_start(uint32_t addr); // the flash page holding addr
uint32_t any_hw_page_size(uint32_t addr);
bool any_hw_flash_erase(uint32_t page); // any page, unguarded: the ways only
bool any_hw_flash_program(uint32_t addr, uint32_t value);
void any_hw_backup_open(void); // clock and write access to the backup domain
bool any_hw_is_ram(uint32_t addr);
// Erase the page the image starts in, from RAM, then reset
__attribute__((noreturn)) void any_hw_erase_self(uint32_t page);

#if defined(SOUL_ANY_START)
// --- src/soul_any_start.c: vectors, image check and rescue for the chips
// whose port was made for the movable image (F4, GD32F303). The chip gives:
#include "soul_vendor.h"
void any_hw_feed(void);                      // the watchdog, from the first instruction
void any_hw_quiesce(void);                   // peripherals and clocks as after a reset
void any_hw_reset_cause(bool *power_on, bool *wdt); // and clear the flags
void any_hw_wdt_start(void);                 // about 8 s
volatile uint32_t *any_hw_keep(uint32_t i);  // backup register i (0..4)
void any_hw_erase_pages(void);               // Soul's own pages
// ... and calls:
void any_rescue_start(void); // from board_init: may leave for the updater
void any_rescue_task(void);  // from board_task
uint32_t any_usb_taken(void); // the SOUL_REQUEST_USB word this start took
// This start's USB port never saw a PC: note `request` and start again
__attribute__((noreturn)) void any_usb_retry(uint32_t request);
__attribute__((noreturn)) void any_leave(uint32_t request, bool keep_settings);
uint32_t any_tries(void); // both ports silent so often (a crystal not known)
void any_set_tries(uint32_t n);
#endif
#endif

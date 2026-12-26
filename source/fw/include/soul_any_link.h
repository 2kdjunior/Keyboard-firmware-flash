/*
 * Movable images (include/soul_any.h): build.py includes this before every
 * Soul source instead of passing -DFLASH_SIZE and friends. The values are
 * linker symbols, so they end up in words the PC side can move.
 */
#pragma once
#if !defined(__ASSEMBLER__)
extern const unsigned char _any_wl_off[], _any_end_off[];
#define FLASH_SIZE ((unsigned long)_any_end_off)
#define WL_BASE_ADDRESS ((unsigned long)_any_wl_off)
#define FLASH_NUM_SECTORS (FLASH_SIZE / FLASH_SECTOR_SIZE)
#endif

/*
 * Soul CH32V image info block: 32 bytes at image offset 0x1A0, right after
 * the vector table (src/hardware/ch32v30x/startup.c). build.py fills in the
 * size and CRC; a PC-side flasher reads the rest to check that the image is
 * for the address it is about to write, and that the chip has enough RAM.
 * The layout is FIXED (docs/CH32V.md, "Image layout").
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdint.h>

#define CH32V_IMAGE_MAGIC "SOULCH32"
#define CH32V_IMAGE_OFFSET 0x1A0u
#define CH32V_IMAGE_VERSION 1

// flags
#define CH32V_IMG_BARE 0x01   // installed at the bottom of flash (WCH ISP route)
#define CH32V_IMG_VENDOR 0x02 // behind a maker's bootloader (app_origin > 0)
#define CH32V_IMG_OFFER 0x04  // offered to owners (research builds: 0)

typedef struct __attribute__((packed)) {
  char magic[8];          // "SOULCH32"
  uint8_t version;        // CH32V_IMAGE_VERSION
  uint8_t flags;          // CH32V_IMG_*
  uint16_t ram_kb;        // RAM the build needs (KB, from 0x20000000)
  uint32_t app_origin;    // where the image goes, flash offset (0, 0x4000 ...)
  uint32_t image_size;    // bytes from app_origin (build.py)
  uint32_t image_crc;     // CRC-32 (zlib) of the image with this field 0 (build.py)
  uint32_t settings_from; // first flash offset Soul writes (its own pages)
  uint32_t settings_end;  // flash offset after the last one
} ch32v_image_t;

_Static_assert(sizeof(ch32v_image_t) == 32, "ch32v_image_t layout");

extern const ch32v_image_t ch32v_image;

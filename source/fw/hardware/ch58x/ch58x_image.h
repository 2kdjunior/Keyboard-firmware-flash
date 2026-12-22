/*
 * Soul CH58x image info block: 32 bytes at image offset 0x1A0, right after
 * the vector table (src/hardware/ch58x/startup.c), and the RongYuan chip
 * label at image offset 0x300 (flash 0x5300). build.py fills in the size and
 * CRC; app/ry6602.mjs reads the rest before it sends the image to the
 * RongYuan boot. The layout is FIXED (docs/CH58X.md, "Image layout").
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdint.h>

#define CH58X_IMAGE_MAGIC "SOULCH58"
#define CH58X_IMAGE_OFFSET 0x1A0u
#define CH58X_LABEL_OFFSET 0x300u
#define CH58X_IMAGE_VERSION 1

// flags
#define CH58X_IMG_RY 0x02    // behind the RongYuan boot (app at 0x5000)
#define CH58X_IMG_OFFER 0x04 // offered to owners (research builds: 0)
#define CH58X_IMG_HS 0x08    // has the CH585 high-speed USB driver

typedef struct __attribute__((packed)) {
  char magic[8];          // "SOULCH58"
  uint8_t version;        // CH58X_IMAGE_VERSION
  uint8_t flags;          // CH58X_IMG_*
  uint16_t ram_kb;        // RAM the build needs (KB, from 0x20000000)
  uint32_t app_origin;    // flash offset of the image (0x5000)
  uint32_t image_size;    // bytes from app_origin (build.py)
  uint32_t image_crc;     // CRC-32 (zlib) of the image with this field 0 (build.py)
  uint32_t settings_from; // first flash offset Soul writes (its own pages)
  uint32_t settings_end;  // flash offset after the last one (0x60000)
} ch58x_image_t;

_Static_assert(sizeof(ch58x_image_t) == 32, "ch58x_image_t layout");

extern const ch58x_image_t ch58x_image;
extern const char ch58x_label[16];

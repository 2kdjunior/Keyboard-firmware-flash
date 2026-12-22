/*
 * The Soul CH32V image info block (ch32v_image.h), right after the vector
 * table; build.py fills in the size and the CRC.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#include "ch32v_image.h"

#if !defined(CH32V_IMAGE_FLAGS)
#define CH32V_IMAGE_FLAGS CH32V_IMG_BARE
#endif

__attribute__((section(".ch32info"), used)) const ch32v_image_t ch32v_image = {
    .magic = CH32V_IMAGE_MAGIC,
    .version = CH32V_IMAGE_VERSION,
    .flags = CH32V_IMAGE_FLAGS,
    .ram_kb = 0,        // build.py
    .app_origin = 0,    // build.py
    .image_size = 0,    // build.py
    .image_crc = 0,     // build.py
    .settings_from = 0, // build.py
    .settings_end = FLASH_SIZE,
};

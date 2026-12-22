/*
 * The Soul CH58x image info block and the RongYuan chip label
 * (ch58x_image.h). build.py fills in the size and the CRC and checks that
 * both sit where the boot and the PC flasher look for them.
 *
 * The label: the RongYuan boot starts the program at 0x5000 only when the
 * 16 bytes at 0x5300 equal its own label ("CH584M 1KKB 1M  " on the ry6602
 * boards, tapir/epomaker-th80-v2-patches re/FINDINGS.md). It is not a
 * signature: every stock image for the platform carries the same bytes.
 * app/ry6602.mjs compares it with the owner's stock file before it sends
 * anything.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#include "ch58x_image.h"

#if !defined(CH58X_IMAGE_FLAGS)
#define CH58X_IMAGE_FLAGS CH58X_IMG_RY
#endif
#if !defined(CH58X_LABEL)
#define CH58X_LABEL "CH584M 1KKB 1M  "
#endif
_Static_assert(sizeof(CH58X_LABEL) == 17, "the label is 16 characters");

__attribute__((section(".ch58xinfo"), used)) const ch58x_image_t ch58x_image = {
    .magic = CH58X_IMAGE_MAGIC,
    .version = CH58X_IMAGE_VERSION,
    .flags = CH58X_IMAGE_FLAGS,
    .ram_kb = 0,        // build.py
    .app_origin = 0,    // build.py
    .image_size = 0,    // build.py
    .image_crc = 0,     // build.py
    .settings_from = 0, // build.py
    .settings_end = FLASH_SIZE,
};

__attribute__((section(".ch58xlabel"), used, nonstring)) const char ch58x_label[16] = CH58X_LABEL;

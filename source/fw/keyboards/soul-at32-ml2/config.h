/*
 * Soul AT32 HE installed through MadLions' own updater (MAD68 HE V2, MAD60 HE
 * V2, ...): no case opening. See include/soul_vendor.h for the safety net.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

// Before soul_vendor.h, which declares the vendor-only calls
#define SOUL_AT32_VENDOR SOUL_VENDOR_MADLIONS_V2
// Work while it settles (r6): the matrix works on each select address's keys
// while the next address settles, instead of the CPU only waiting (the
// settle and ADC sample times are unchanged; hardware/at32f405xx/board_def.h)
#define SA_SETTLE_WORK 1
// (r7) The matrix tells the layout when a key changed and runs it after each
// column: a change goes to USB in the middle of the scan (src/layout.c)
#define MATRIX_CHANGE_HOOK 1
#include "../soul-at32/config.h"
#include "soul_vendor.h"

// USB-C goes to the high-speed core's own PHY (PB14/PB15, 12 MHz crystal)
#define SOUL_AT32_USB_PORT 1

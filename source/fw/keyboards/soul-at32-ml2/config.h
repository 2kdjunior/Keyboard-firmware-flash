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
// Key filter 2 (matrix_filter2.h): the constants for this many us a scan
#define MATRIX_FILTER2 238
// A bottom-out reading counts as settled after 6 ms, as at 1,300 scans/s where
// 8 scans were chosen (matrix.h). Needed with this filter: it stays so close
// to a moving key that "raw near filtered" alone no longer means "still"
#define MATRIX_BOTTOM_OUT_SETTLE_FRAMES 25
#include "../soul-at32/config.h"
#include "soul_vendor.h"

// USB-C goes to the high-speed core's own PHY (PB14/PB15, 12 MHz crystal)
#define SOUL_AT32_USB_PORT 1

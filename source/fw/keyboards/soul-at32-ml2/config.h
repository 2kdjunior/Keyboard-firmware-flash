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
// The scan runs by itself (r7, 3.0 any wiring): timer -> ADC sequence -> DMA
// -> interrupt (src/soul_at32.c "The chain")
#define SA_CHAIN 1
// The MAD Light 60 HE itself (src/soul_at32.c sa_play_settle)
#define SA_MADLIGHT_SETTLE_US 16
// Key filter 2 (matrix_filter2.h): the constants for this many us a scan
// until the scan's own time is known
#define MATRIX_FILTER2 223
// "16,000 Hz": a second keyboard on USB, off until it is asked for
// (include/soul_lanes.h)
#define SOUL_TWO_LANES 1
// The report of a key that changed goes out before what is written down about
// it (src/matrix.c)
#define MATRIX_REPORT_FIRST 1
// ... and does not wait for a frame of the lights (src/rgb.c)
#define MATRIX_LIVE_POLL 1
// The live reading in step with the PC's questions (round 9, soul_at32_hw.c)
#define SA_USB_LOCK 1
#include "../soul-at32/config.h"
#include "soul_vendor.h"

// USB-C goes to the high-speed core's own PHY (PB14/PB15, 12 MHz crystal)
#define SOUL_AT32_USB_PORT 1

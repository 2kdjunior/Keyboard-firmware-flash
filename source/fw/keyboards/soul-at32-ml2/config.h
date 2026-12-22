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
// The scan runs by itself (r7): timer -> ADC sequence -> DMA -> interrupt
// (src/soul_at32.c "The chain"). Select-only wirings; anything else, and a
// chain that does not deliver, is read by the old blocking walk.
#define SA_CHAIN 1
// Playing timing: the wait after the select lines change, and the ADC's
// sample time. A settle the keyboard has proved for itself (SCAN op 21)
// goes before SA_PLAY_SETTLE_US. SA_PLAY_SAMPLE: 0 = 28.5 ADC cycles, 1 =
// 13.5, 2 = 7.5 (at 27 MHz, plus 12.5 cycles for the conversion)
#define SA_PLAY_SETTLE_US 20
#define SA_PLAY_SAMPLE 0
// The chain counts its frames (ANALOG_HAS_FRAME_COUNT); the key filter stays
// what the other Soul AT32 builds use (config.h MATRIX_EMA_ALPHA_EXPONENT,
// MATRIX_LOOP_FAST_DELTA)
#define MATRIX_FRAME_EMA_EXPONENT 3
#define MATRIX_FRAME_EMA_FAST_DELTA 64
// (r7) The matrix tells the layout when a key changed and runs it after each
// column: a change goes to USB in the middle of the scan (src/layout.c)
#define MATRIX_CHANGE_HOOK 1
#include "../soul-at32/config.h"
#include "soul_vendor.h"

// USB-C goes to the high-speed core's own PHY (PB14/PB15, 12 MHz crystal)
#define SOUL_AT32_USB_PORT 1

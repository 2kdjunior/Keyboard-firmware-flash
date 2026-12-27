/*
 * Soul for any Artery AT32F402 / AT32F405 Hall effect keyboard, at any start
 * address (docs/ANY-CHIP.md, include/soul_any.h): Soul AT32 with the key
 * finder, the fast scan of the MadLions V2 build where the wiring allows it,
 * and both USB ports tried at start-up. The PC moves the image and fills in
 * the maker's way back (app/anyfw.mjs).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

// Before soul_vendor.h, which declares the vendor-only calls
#define SOUL_AT32_VENDOR SOUL_VENDOR_ANY
#define SOUL_ANY_ERASED 0xFFFFFFFFu
// The scan that runs by itself, as keyboards/soul-at32-ml2 (see there for
// each of these): used for select-only wirings, anything else is read by the
// blocking walk
#define SA_SETTLE_WORK 1
#define SA_CHAIN 1
#define SA_PLAY_SETTLE_US 20
#define SA_MADLIGHT_SETTLE_US 16
#define SA_PLAY_SAMPLE 0
#define MATRIX_FRAME_EMA_EXPONENT 3
#define MATRIX_FRAME_EMA_FAST_DELTA 64
#define MATRIX_CHANGE_HOOK 1
// Key filter 2 with the levels of the slower wirings (matrix_filter2.h): this
// image does not know which one it will get
#define MATRIX_FILTER2 1200
#define MATRIX_BOTTOM_OUT_SETTLE_FRAMES 25
#define SOUL_TWO_LANES 1
#define MATRIX_LIVE 1
#define MATRIX_REPORT_FIRST 1
#define MATRIX_LIVE_POLL 1
#define SA_USB_LOCK 1
#include "../soul-at32/config.h"
#include "soul_vendor.h"
#include "soul_any.h"
#define SOUL_ANY_CHIP SOUL_ANY_CHIP_AT32F405

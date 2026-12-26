/*
 * WCH CH584 / CH585 driver settings (Soul CH58x, docs/CH58X.md).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

// ADC resolution in bits, set by `scripts/make.py`
#if ADC_RESOLUTION != 12
#error "Unsupported ADC resolution"
#endif

// The core runs at 62.4 MHz: the PLL from the 32 MHz crystal (every CH58x
// keyboard carries one for its radio), WCH's usual setting for these chips
#define CH58X_F_CPU 62400000u

// The RongYuan boot (flash 0x0000-0x4FFF) owns 0x0000-0x4FFF; it starts the
// program at 0x5000 when the 16-byte chip label at 0x5300 is right, and
// rewrites 0x5000-0x5FFFF when asked to (docs/CH58X.md)
#define CH58X_RY_FLAG_PAGE 0x4000u
#define CH58X_RY_FLAG 0x55AA55AAu
#define CH58X_RY_APP 0x5000u
#define CH58X_RY_APP_END 0x60000u
#define CH58X_RY_LABEL_AT 0x5300u

// What the universal builds' scan gives the matrix
#include "hardware/sa_chain_def.h"

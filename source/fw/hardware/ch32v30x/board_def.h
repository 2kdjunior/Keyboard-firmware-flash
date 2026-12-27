/*
 * WCH CH32V30x (CH32V303 / CH32V305 / CH32V307) driver settings.
 * See docs/CH32V.md and include/../hardware/ch32v30x/ch32v30x.h.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

//--------------------------------------------------------------------+
// ADC Configuration
//--------------------------------------------------------------------+

#if !defined(ADC_NUM_SAMPLE_CYCLES)
// Sample time code of every conversion (SAMPTRx, 3 bits a channel): 1 =
// 7.5 cycles. ADC clock = PCLK2 (72 MHz) / 6 = 12 MHz, so (7.5 + 12.5) /
// 12 MHz = 1.67 us a reading.
#define ADC_NUM_SAMPLE_CYCLES 1
#endif

// ADC resolution in bits, set by `scripts/make.py`
#if ADC_RESOLUTION != 12
#error "Unsupported ADC resolution"
#endif

//--------------------------------------------------------------------+
// Clock
//--------------------------------------------------------------------+

// The core always runs from the internal 8 MHz oscillator x 18 = 144 MHz:
// the board's crystal (if any) is not known in advance. The crystal is only
// used for the high-speed USB PHY (board.c).
#define CH32_HSI_HZ 8000000u

// What the universal builds' scan gives the matrix
#include "hardware/sa_chain_def.h"

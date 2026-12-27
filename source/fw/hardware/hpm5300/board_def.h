/*
 * HPMicro HPM5300 driver settings (fw/scripts/drivers.py HPM5300).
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

// Readings are 12-bit like every other Soul chip (the ADC16 is run at its
// 12-bit setting): the finder's thresholds and the settings' scale stay the
// same as on the AT32F405
#if ADC_RESOLUTION != 12
#error "Unsupported ADC resolution"
#endif

// ADC16 sample time in ADC clocks (the ADC clock is 50 MHz, below): with
// the 12-bit conversion about 0.4 us a reading. Multiplexer outputs have a
// few kOhm in series, so this is longer than the shortest setting.
#if !defined(HPM_ADC_SAMPLE_CYCLES)
#define HPM_ADC_SAMPLE_CYCLES 10
#endif

//--------------------------------------------------------------------+
// USB Configuration
//--------------------------------------------------------------------+

// TinyUSB 0.20.0 has no HPMicro entry of its own (HPMicro's copy in hpm_sdk
// adds one with this number): the controller is described here instead, the
// same values as hpm_sdk's middleware/tinyusb/src/common/tusb_mcu.h
#define OPT_MCU_HPM 2600
#define TUP_USBIP_CHIPIDEA_HS
#define TUP_DCD_ENDPOINT_MAX 16
#define TUP_RHPORT_HIGHSPEED 1
#define TUP_DCD_EDPT_CLOSE_API

// One USB controller with its own high-speed PHY (USB0, TinyUSB port 0)
#if !defined(BOARD_TUD_RHPORT)
#define BOARD_TUD_RHPORT 0
#endif
#define BOARD_TUD_MAX_SPEED OPT_MODE_HIGH_SPEED

//--------------------------------------------------------------------+
// Clocks
//--------------------------------------------------------------------+

// CPU clock after board_init (PLL0 960 MHz / 2). F_CPU comes from build.py.
// The machine timer runs from the 24 MHz crystal oscillator.
#define HPM_MCHTMR_HZ 24000000u

// What the universal builds' scan gives the matrix
#include "hardware/sa_chain_def.h"

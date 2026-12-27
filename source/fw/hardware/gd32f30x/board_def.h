/*
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details.
 *
 * You should have received a copy of the GNU General Public License along with
 * this program. If not, see <https://www.gnu.org/licenses/>.
 */

// GigaDevice GD32F30x (GD32F303 on the Wooting 60HE+) driver settings.
// Facts about the Wooting 60HE+ come from openwoot (Mewski/openwoot, MIT,
// boards/wooting-60he-plus, crates/openwoot-gd32f3) and from wooting-spoof's
// published flash map; GD32F30x register names from GigaDevice's firmware
// library (BSD-3). See keyboards/wooting-60he-plus/README.md.

#pragma once

//--------------------------------------------------------------------+
// ADC Configuration
//--------------------------------------------------------------------+

#if !defined(ADC_NUM_SAMPLE_CYCLES)
// Sample time of every conversion. The ADC clock is APB2 / 4 = 30 MHz; each
// conversion is oversampled 8 times in hardware, so one input takes
// 8 x (7.5 + 12.5) cycles = 5.3 us. openwoot (taken from the stock
// firmware) samples for 1.5 cycles; 7.5 leaves a margin for the
// multiplexer's output resistance (not measured on a keyboard).
#define ADC_NUM_SAMPLE_CYCLES ADC_SAMPLETIME_7POINT5
#endif

// Hardware oversampling of each conversion (GD32F30x ADC_OVSAMPCTL): 8
// conversions, sum shifted right by 3, so the result stays 12 bits
#if !defined(ADC_HW_OVERSAMPLE_RATIO)
#define ADC_HW_OVERSAMPLE_RATIO ADC_OVERSAMPLING_RATIO_MUL8
#define ADC_HW_OVERSAMPLE_SHIFT ADC_OVERSAMPLING_SHIFT_3B
#endif

// The DMA interrupt counts finished frames and multiplexer columns
#define ANALOG_HAS_FRAME_COUNT 1
#define ANALOG_HAS_COLUMN_SEQ 1
// As many keys as the build has slots (`analog_num_keys`; quiet keys)
#define ANALOG_HAS_KEY_COUNT 1
#if defined(MATRIX_LIVE)
// Keys that matter now are read again between the columns (`analog_live_set`),
// every third time one that is only held (`analog_live_fast`)
#define ANALOG_HAS_LIVE 1
#define ANALOG_LIVE_FAST 3
// How the keys are read, for the program (`analog_scan_state`)
#define ANALOG_HAS_SCAN_STATE 1
#endif

#if ADC_RESOLUTION != 12
#error "gd32f30x: 12-bit ADC only"
#endif

//--------------------------------------------------------------------+
// USB Configuration
//--------------------------------------------------------------------+

// USBD, full speed only (the GD32F303 has no high-speed USB), TinyUSB port 0
#define BOARD_TUD_RHPORT 0

// External D+ pull-up switched by a GPIO (no pull-up inside the USBD core).
// Wooting 60HE+: PA15 (openwoot, boards/wooting-60he-plus/src/lib.rs).
#if !defined(BOARD_USB_PULLUP_PORT)
#define BOARD_USB_PULLUP_PORT GPIOA
#define BOARD_USB_PULLUP_PIN GPIO_PIN_15
#endif

//--------------------------------------------------------------------+
// Rescue Configuration
//--------------------------------------------------------------------+

// Consecutive starts that never reached a configured USB connection, after
// which the next start goes to the maker's update mode
#if !defined(BOARD_RESCUE_MAX_FAILED_BOOTS)
#define BOARD_RESCUE_MAX_FAILED_BOOTS 2
#endif

// Free watchdog (FWDGT) timeout in milliseconds; the main loop refreshes it
#if !defined(BOARD_RESCUE_WATCHDOG_MS)
#define BOARD_RESCUE_WATCHDOG_MS 2000
#endif

#if !defined(BOARD_RESCUE_ON_WATCHDOG)
#define BOARD_RESCUE_ON_WATCHDOG 1
#endif

// COMMAND_READ_MEMORY: read-only access to the bootloader, the maker's pages
// at the end of flash and the unique ID, so the program can back them up
#define BOARD_HAS_READ_MEMORY

//--------------------------------------------------------------------+
// Flash safety
//--------------------------------------------------------------------+

// Nothing below this offset is ever erased or written (the maker's
// bootloader plus the whole image, which must end below 0x08040000)
#if !defined(GD32_FLASH_WRITE_FLOOR)
#define GD32_FLASH_WRITE_FLOOR 0x40000
#endif
// Nothing at or above this offset is ever erased or written: the second flash
// bank (0x08080000 on), with Wooting's serial page and factory pages at its
// end, is not part of this driver's flash map at all
#define GD32_FLASH_BANK0_END 0x80000

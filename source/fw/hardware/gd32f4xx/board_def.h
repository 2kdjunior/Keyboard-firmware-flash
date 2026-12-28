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

// GigaDevice GD32F4xx (GD32F425 on the Wooting 80HE) driver settings.
// Register facts for the Wooting 80HE come from openwoot (Mewski/openwoot,
// MIT, docs/hardware.md); the GD32F4xx library names come from GigaDevice's
// firmware library (BSD-3). See keyboards/wooting-80he/README.md.

#pragma once

//--------------------------------------------------------------------+
// ADC Configuration
//--------------------------------------------------------------------+

#if !defined(ADC_NUM_SAMPLE_CYCLES)
// Sample time of every conversion. ADC clock is HCLK / 5 = 40 MHz, so 15
// cycles + 12 for the conversion = 0.675 us. openwoot (on hardware) samples
// for 3 cycles; 15 is a margin for the multiplexer's output resistance
// (untested on hardware).
#define ADC_NUM_SAMPLE_CYCLES ADC_SAMPLETIME_15
#endif

// The DMA interrupt counts finished frames (`analog_frame_count`) and finished
// multiplexer columns (`analog_column_seq`), as on the STM32F405 driver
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

#if !defined(ADC_OVERSAMPLE)
// Conversions per multiplexer input per select state, averaged. The regular
// sequence holds at most 16 conversions.
#define ADC_OVERSAMPLE 2
#endif

#if ADC_RESOLUTION == 12
#define ADC_RESOLUTION_GD ADC_RESOLUTION_12B
#elif ADC_RESOLUTION == 10
#define ADC_RESOLUTION_GD ADC_RESOLUTION_10B
#elif ADC_RESOLUTION == 8
#define ADC_RESOLUTION_GD ADC_RESOLUTION_8B
#elif ADC_RESOLUTION == 6
#define ADC_RESOLUTION_GD ADC_RESOLUTION_6B
#else
#error "Unsupported ADC resolution"
#endif

//--------------------------------------------------------------------+
// USB Configuration
//--------------------------------------------------------------------+

// USBHS (a Synopsys DWC2 core) with an external ULPI transceiver (USB3300
// class on the Wooting 80HE). TinyUSB runs it through its STM32F4 DWC2 path
// with the port header dwc2_gd32f4.h; it is the only controller there, so it
// is TinyUSB port 0.
#define BOARD_TUD_RHPORT 0
// High speed (TinyUSB's STM32F4 default is full speed)
#define BOARD_TUD_MAX_SPEED OPT_MODE_HIGH_SPEED
// USBHS registers (GigaDevice keeps this address in its USB library only)
#define GD32_USBHS_BASE 0x40040000U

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

// Go to update mode after a watchdog reset (needs RAM to survive the
// bootloader, which is not known for the Wooting bootloader)
#if !defined(BOARD_RESCUE_ON_WATCHDOG)
#define BOARD_RESCUE_ON_WATCHDOG 1
#endif

// COMMAND_READ_MEMORY: read-only access to the bootloader, the maker's pages
// at the end of flash and the unique ID, so the program can back them up.
// There is no way to write any of them: this driver has no
// BOARD_HAS_BOOTLOADER_INSTALL, and flash.c only writes the settings sector.
#define BOARD_HAS_READ_MEMORY

//--------------------------------------------------------------------+
// Flash safety
//--------------------------------------------------------------------+

// Nothing below this offset is ever erased or written (the maker's
// bootloader plus the image), whatever WL_BASE_ADDRESS says
#if !defined(GD32_FLASH_WRITE_FLOOR)
#define GD32_FLASH_WRITE_FLOOR 0x80000
#endif
// Highest sector the firmware may erase (sector 10, 0x080C0000-0x080DFFFF).
// Sector 11 holds the Wooting serial page and the bootloader's completion
// marker and is not part of this driver's flash map at all.
#define GD32_FLASH_LAST_SECTOR 10

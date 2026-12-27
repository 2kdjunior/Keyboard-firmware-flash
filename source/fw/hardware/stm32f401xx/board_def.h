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

#pragma once

// STM32F401xC / STM32F401xE / STM32F411xE at 84 MHz (or 72 MHz, set by
// keyboard.json hardware.sysclk), factory ROM DFU bootloader, USB on OTG_FS
// (PA11/PA12). The analog, flash, CRC, timer and RGB code is the
// STM32F405 driver's (src/hardware/stm32f401xx/*.c include it), so this file
// gives the same settings that driver reads.

//--------------------------------------------------------------------+
// ADC Configuration
//--------------------------------------------------------------------+

#if !defined(ADC_NUM_SAMPLE_CYCLES)
// Number of sample cycles for each ADC conversion (ADC clock 21 MHz, as on
// the F405)
#define ADC_NUM_SAMPLE_CYCLES ADC_SAMPLETIME_28CYCLES
#endif

// The ADC interrupt counts finished frames (`analog_frame_count`)
#define ANALOG_HAS_FRAME_COUNT 1
// ... and finished multiplexer columns (`analog_column_seq`)
#define ANALOG_HAS_COLUMN_SEQ 1
// ... and watches its own chain (as the F405's board_def.h says)
#define ANALOG_HAS_HEALTH 1
// How the keys are read, for the program (`analog_scan_state`, STATS 0xB3)
#define ANALOG_HAS_SCAN_STATE 1
// As many keys as the build has slots (`analog_num_keys`; quiet keys)
#define ANALOG_HAS_KEY_COUNT 1
#if defined(ADC_QUICK_SETTLE)
// The quick scan waits a little for a main loop that falls behind
// (`analog_column_worked`)
#define ANALOG_HAS_PACE 1
#endif
#if defined(MATRIX_LIVE) && defined(ADC_QUICK_SETTLE)
// Keys that matter now are read again between the columns (`analog_live_set`),
// as long as the shorter times run
#define ANALOG_HAS_LIVE 1
// ... those that move more often than those that are held (`analog_live_fast`):
// every third live reading is of a held one
#define ANALOG_LIVE_FAST 3
#endif

#if !defined(ADC_OVERSAMPLE)
// Conversions per multiplexer input per select state, averaged. The regular
// sequence holds at most 16 conversions, so boards with many multiplexer
// inputs get fewer (keyboard config.h can set it).
#if defined(ADC_NUM_MUX_INPUTS)
#define BOARD_ADC_MUX_IN ADC_NUM_MUX_INPUTS
#else
#define BOARD_ADC_MUX_IN 0
#endif
#if defined(ADC_NUM_RAW_INPUTS)
#define BOARD_ADC_RAW_IN ADC_NUM_RAW_INPUTS
#else
#define BOARD_ADC_RAW_IN 0
#endif
#if BOARD_ADC_MUX_IN * 3 + BOARD_ADC_RAW_IN <= 16
#define ADC_OVERSAMPLE 3
#elif BOARD_ADC_MUX_IN * 2 + BOARD_ADC_RAW_IN <= 16
#define ADC_OVERSAMPLE 2
#else
#define ADC_OVERSAMPLE 1
#endif
#endif

// ADC resolution in bits, set by `scripts/make.py`
#if ADC_RESOLUTION == 12
#define ADC_RESOLUTION_HAL ADC_RESOLUTION_12B
#elif ADC_RESOLUTION == 10
#define ADC_RESOLUTION_HAL ADC_RESOLUTION_10B
#elif ADC_RESOLUTION == 8
#define ADC_RESOLUTION_HAL ADC_RESOLUTION_8B
#elif ADC_RESOLUTION == 6
#define ADC_RESOLUTION_HAL ADC_RESOLUTION_6B
#else
#error "Unsupported ADC resolution"
#endif

//--------------------------------------------------------------------+
// USB Configuration
//--------------------------------------------------------------------+

// The F401/F411 have one USB core, OTG_FS, on PA11/PA12
#define BOARD_TUD_RHPORT 0

//--------------------------------------------------------------------+
// Watchdog
//--------------------------------------------------------------------+

// Watchdog timeout in milliseconds; board_task refreshes it. The F405 flash
// code stretches it while a 128 KB sector is erased and puts it back to this.
#if !defined(BOARD_RESCUE_WATCHDOG_MS)
#define BOARD_RESCUE_WATCHDOG_MS 2000
#endif

//--------------------------------------------------------------------+
// Keyboard hooks
//--------------------------------------------------------------------+

// Called by board_init once the clocks run, before anything else is set up,
// and by every board_task. Weak, empty by default (keychron.c has the
// Keychron / Lemokey HE ones).
void board_keyboard_init(void);
void board_keyboard_task(void);

#if defined(KEYCHRON_HE)
// The Mac/Win slide switch picks the default layer (Win 0, Mac 2)
uint8_t keychron_default_layer(void);
#if defined(KEYCHRON_OS_SWITCH_PORT)
#define BOARD_DEFAULT_LAYER() keychron_default_layer()
#endif
// A Keychron board left on Bluetooth / 2.4 GHz with no USB host sleeps
// (stop mode) instead of draining its battery: the RAM flag below asks for it
// across a reset, so the sleep starts with the clocks in their reset state
// and the watchdog not running
void keychron_sleep(void);
// Reset into keychron_sleep (board.c)
void board_request_sleep(void);
#define KEYCHRON_SLEEP_MAGIC 0x534C4550u // "SLEP"
#endif

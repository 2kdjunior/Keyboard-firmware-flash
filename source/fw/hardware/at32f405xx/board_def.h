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

//--------------------------------------------------------------------+
// ADC Configuration
//--------------------------------------------------------------------+

#if !defined(ADC_NUM_SAMPLE_CYCLES)
// Number of sample cycles for each ADC conversion
#define ADC_NUM_SAMPLE_CYCLES ADC_SAMPLETIME_7_5
#endif

#if !defined(SOUL_AT32_UNIVERSAL)
// The ADC interrupt counts finished frames (`analog_frame_count`). The Soul
// AT32 scan (src/soul_at32.c) reads every key in `analog_task` instead, so
// there every `matrix_scan` call is a new frame.
#define ANALOG_HAS_FRAME_COUNT 1
#if defined(SPI_ADC_COLUMNS)
// Two ADCs outside the chip (src/hardware/at32f405xx/spi_adc_scan.c), round 9:
// each multiplexer position is a column, worked on while the next one settles,
// and the keys that matter are read again between them
#define ANALOG_HAS_KEY_COUNT 1
#define ANALOG_HAS_COLUMN_SEQ 1
#define ANALOG_HAS_COLUMN_HOOK 1
#define ANALOG_HAS_SCAN_US 1
#define ANALOG_HAS_SCAN_STATE 1
#define ANALOG_HAS_LIVE 1
#define ANALOG_LIVE_FAST 1 // (only positions with live keys take longer)
#endif
#if defined(SOUL_INSTANT)
// The readings come from three reader processors (instant_link.c): columns by
// the clock, moving keys as soon as their frame is in, also keys that were at
// rest until then, and one reader's keys let go when it falls silent
#define ANALOG_HAS_KEY_COUNT 1
#define ANALOG_HAS_COLUMN_SEQ 1
#define ANALOG_HAS_LIVE 1
#define ANALOG_LIVE_KEYS 12
#define ANALOG_LIVE_WAKE 1
#define ANALOG_HAS_HEALTH 1
#define ANALOG_HAS_KEY_RELEASE 1
#endif
#else
// The wiring block says how many keys the board has (`analog_num_keys`):
// the matrix works only on those (r6: 61 of the 110 key slots on the MAD
// Light 60 HE, about 40 % of every frame)
#define ANALOG_HAS_KEY_COUNT 1
#if defined(SA_SETTLE_WORK)
// r6 (MAD Light 60 HE build): the walk hands the matrix one column per
// select address and lets it work while the next address settles
// (src/soul_at32.c sa_walk, src/matrix.c matrix_column_hook).
#define ANALOG_HAS_COLUMN_SEQ 1
#define ANALOG_HAS_COLUMN_HOOK 1
#endif
#if defined(SA_CHAIN)
// r7: readings come in by themselves, so a main-loop pass is no new frame
#define ANALOG_HAS_FRAME_COUNT 1
// 3.0: how long a scan takes depends on the wiring and on the settle the
// keyboard has learnt (analog_scan_us)
#define ANALOG_HAS_SCAN_US 1
// round 8: and moving keys can be read between its addresses
#define ANALOG_HAS_LIVE 1
#endif
#endif

// STATS (0xB3): the host wait is timed in the USB interrupt (board.c), not
// a whole blocking scan later in the main loop (r6)
#define SOUL_STATS_KB_IRQ 1

// ADC resolution in bits, set by `scripts/make.py`
#if ADC_RESOLUTION != 12
#error "Unsupported ADC resolution"
#endif

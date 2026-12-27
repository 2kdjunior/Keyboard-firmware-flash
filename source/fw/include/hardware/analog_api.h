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

#include "common.h"

//--------------------------------------------------------------------+
// Analog Configuration
//--------------------------------------------------------------------+

// Maximum ADC value
#define ADC_MAX_VALUE ((1 << ADC_RESOLUTION) - 1)

#if !defined(ADC_NUM_MUX_INPUTS)
// Number of ADC inputs that are connected to the multiplexer
#define ADC_NUM_MUX_INPUTS 0
#endif

#if ADC_NUM_MUX_INPUTS > 0
#if !defined(ADC_MUX_INPUT_CHANNELS)
#error "ADC_MUX_INPUT_CHANNELS is not defined"
#endif

#if !defined(ADC_NUM_MUX_SELECT_PINS)
#error "ADC_NUM_MUX_SELECT_PINS is not defined"
#endif

#if defined(ADC_MUX_SHIFT_REGISTER)
// Columns from a shift register (keyboard.json analog.mux.shift_register)
#if !defined(ADC_MUX_SHIFT_COLUMNS) || !defined(ADC_MUX_SHIFT_START) ||       \
    !defined(ADC_MUX_SHIFT_DS_PORT) || !defined(ADC_MUX_SHIFT_CP_PORT) ||      \
    !defined(ADC_MUX_SHIFT_MR_PORT)
#error "ADC_MUX_SHIFT_REGISTER needs ADC_MUX_SHIFT_{COLUMNS,START,DS_*,CP_*,MR_*}"
#endif
#else
#if !defined(ADC_MUX_SELECT_PORTS)
#error "ADC_MUX_SELECT_PORTS is not defined"
#endif

#if !defined(ADC_MUX_SELECT_PINS)
#error "ADC_MUX_SELECT_PINS is not defined"
#endif
#endif

#if !defined(ADC_MUX_INPUT_MATRIX)
#error "ADC_MUX_INPUT_MATRIX is not defined"
#endif

#if !defined(ADC_SAMPLE_DELAY)
// Delay in microseconds to allow the multiplexer outputs to settle
#define ADC_SAMPLE_DELAY 20
#endif

_Static_assert((F_CPU / 1000000) * ADC_SAMPLE_DELAY < 65536,
               "ADC_SAMPLE_DELAY exceeds maximum timer period");
#endif

#if !defined(ADC_NUM_RAW_INPUTS)
// Number of ADC inputs that are connected directly to the keys
#define ADC_NUM_RAW_INPUTS 0
#endif

#if ADC_NUM_RAW_INPUTS > 0
#if !defined(ADC_RAW_INPUT_CHANNELS)
#error "ADC_RAW_INPUT_CHANNELS is not defined"
#endif

#if !defined(ADC_RAW_INPUT_VECTOR)
#error "ADC_RAW_INPUT_VECTOR is not defined"
#endif
#endif

#if !defined(ANALOG_MAX_COLUMNS)
// Most multiplexer columns the driver and the matrix keep apart (more falls
// back to whole frames)
#if defined(ADC_MUX_SHIFT_COLUMNS) && ADC_MUX_SHIFT_COLUMNS > 16
#define ANALOG_MAX_COLUMNS ADC_MUX_SHIFT_COLUMNS
#else
#define ANALOG_MAX_COLUMNS 16
#endif
#endif

// Soul: SOUL_NO_BOARD builds (soul-bytech) have no pin map and no ADC input;
// the driver then reads every key as resting (src/hardware/stm32f405xx/bytech.c)
#if !defined(SOUL_NO_BOARD) &&                                                \
    !(0 < (ADC_NUM_MUX_INPUTS + ADC_NUM_RAW_INPUTS) &&                         \
      (ADC_NUM_MUX_INPUTS + ADC_NUM_RAW_INPUTS) <= ADC_NUM_CHANNELS)
#error "Invalid number of ADC inputs"
#endif

//--------------------------------------------------------------------+
// Analog API
//--------------------------------------------------------------------+

#if defined(ANALOG_HAS_SCAN_STATE)
// How the keys are being read, for the program (3.0, STATS 0xB3 [32..39],
// docs/PROTOCOL.md). A driver with a fast scan that proves itself on the
// board and goes back to a plain one says so here.
enum {
  ANALOG_SCAN_ONE = 1,      // one conversion after the other
  ANALOG_SCAN_PARALLEL = 2, // several ADCs at once
  ANALOG_SCAN_CHAIN = 3,    // runs by itself (timer, ADC, DMA)
  ANALOG_SCAN_QUICK = 4,    // one ADC, times shorter than the maker's
};
// Why the plain scan runs although the build has a faster one
enum {
  ANALOG_SCAN_OK = 0,      // it doesn't
  ANALOG_SCAN_REFUSED = 1, // the check at the start said no
  ANALOG_SCAN_STOPPED = 2, // it stopped or failed while playing
  ANALOG_SCAN_DIFFERS = 3, // the check while playing said no
  ANALOG_SCAN_CRASHED = 4, // the last start did not get through its try
  ANALOG_SCAN_WIRING = 5,  // not possible with this board's wiring
};

/**
 * @brief How the keys are being read
 *
 * @param out 8 bytes: [0] the scan now (ANALOG_SCAN_ONE ..) [1] the fastest
 * this build has [2] why not that one (ANALOG_SCAN_OK ..) [3] times the check
 * while playing went over all keys and passed since power-up (up to 255) [4] the largest
 * average difference of a key the last time, 1/4 counts [5] settle time
 * after a select change, us [6] ADCs in use [7] why keys are no longer read
 * live between the columns (ANALOG_SCAN_DIFFERS), 0 = they are, or never were
 */
void analog_scan_state(uint8_t *out);
#endif

/**
 * @brief Initialize the analog module
 *
 * This function should initialize the ADC peripheral and any other peripherals
 * needed to scan the keys. In a non-blocking implementation, this function
 * can be used to start the ADC conversion loop.
 *
 * @return None
 */
void analog_init(void);

/**
 * @brief Analog task
 *
 * This function will be called before reading the ADC values. In a blocking
 * implementation, this function can be used to start and wait for the ADC
 * conversion to complete.
 *
 * @return None
 */
void analog_task(void);

/**
 * @brief Read the raw ADC value of the specified key
 *
 * @param key Key index
 *
 * @return Raw ADC value
 */
uint16_t analog_read(uint8_t key);

#if defined(ANALOG_HAS_PACE)
/**
 * @brief The matrix has worked on this column: the driver sees how far behind
 * it is, and slows down a little rather than run away from it
 */
void analog_column_worked(uint32_t column);
#endif

#if defined(ANALOG_HAS_LIVE)
/**
 * @brief Live read (round 8): keys to read again and again between the
 * columns, one visit after every `every` columns, or none (n = 0)
 *
 * Costs next to nothing when they are the ones it reads already. A key the
 * driver has no room for is read with its column only, as ever.
 */
#if !defined(ANALOG_LIVE_KEYS)
#define ANALOG_LIVE_KEYS 6
#endif
void analog_live_set(const uint8_t *keys, uint32_t n, uint32_t every);
#if defined(ANALOG_LIVE_FAST)
/**
 * @brief Of the keys the next analog_live_set hands over, the first n move:
 * the driver reads those more often than the ones that are only held
 */
void analog_live_fast(uint32_t n);
/**
 * @brief Bit c: column c has a key that is read live now
 */
uint32_t analog_live_columns(void);
#endif

// One live visit: when it was read (`board_cycle_count`) and the average
// reading of each of its keys, 1/16 counts
typedef struct {
  uint32_t cycles;
  uint8_t n, key[3];
  uint16_t raw16[3];
} analog_live_t;

/**
 * @brief The oldest live visit not taken yet (when more than a few wait, the
 * newest)
 *
 * @return false = there is none
 */
bool analog_live_take(analog_live_t *out);
#endif

#if defined(ANALOG_HAS_REST_HINT)
/**
 * @brief The key's rest reading as the board was set up (Soul AT32: what
 * the key finder read with every key at rest), in `analog_read` units
 *
 * @param key Key index
 *
 * @return The reading, 0 = not known
 */
uint16_t analog_rest_hint(uint8_t key);
#endif

#if defined(ANALOG_HAS_KEY_COUNT)
/**
 * @brief Keys the board really has, from key 0 on
 *
 * A driver whose key count is only known at run time (Soul AT32: the wiring
 * block) defines `ANALOG_HAS_KEY_COUNT`. Keys from this one up to `NUM_KEYS`
 * are not wired: `analog_read` gives them a flat 0 for good, so they never
 * press and the matrix leaves them out of every frame.
 *
 * @return Keys in use (at most `NUM_KEYS`)
 */
uint32_t analog_num_keys(void);
#endif

#if defined(ANALOG_HAS_FRAME_COUNT)
/**
 * @brief Number of ADC frames finished so far
 *
 * A frame is one full pass over every key (the last multiplexer state, or
 * every raw input, converted). The ADC interrupt counts them; the matrix
 * filters and decides key states once per new frame. Drivers that have this
 * define `ANALOG_HAS_FRAME_COUNT` (in their `board_def.h`); without it every
 * `matrix_scan` call counts as a frame.
 *
 * @return Frame count (wraps around)
 */
uint32_t analog_frame_count(void);

/**
 * @brief When the last ADC frame finished
 *
 * @return `board_cycle_count()` at the end of the last frame
 */
uint32_t analog_frame_cycles(void);
#endif

#if defined(ANALOG_HAS_HEALTH)
/**
 * @brief Whether the ADC has delivered no frame for a while, even after the
 * driver started its chain again: every reading is stale, so no key should
 * stay pressed on it
 *
 * @return true while stalled
 */
bool analog_stalled(void);

/**
 * @brief How many times the conversion chain had to be started again (an
 * overrun, a DMA error, or no frame for `ANALOG_STALL_MS`) since power-up
 *
 * @return Count (stops at 65535)
 */
uint32_t analog_fault_count(void);
#endif

#if defined(ANALOG_HAS_SCAN_US)
/**
 * @brief How long a scan of every key takes now
 *
 * @return Microseconds, 0 = not known
 */
uint32_t analog_scan_us(void);
#endif

#if defined(ANALOG_HAS_COLUMN_SEQ)
/**
 * @brief Number of multiplexer columns the matrix can work on one at a time
 *
 * Each column's keys get new readings together, once per frame. 0 when the
 * driver cannot tell (no multiplexer, or raw inputs read with every column):
 * the matrix then works on whole frames.
 *
 * @return Number of columns
 */
uint32_t analog_num_columns(void);
#if defined(ANALOG_LIVE_WAKE)
// Columns converted so far, all together
uint32_t analog_columns_done(void);
#endif

/**
 * @brief The keys read in a column
 *
 * @param column Column index
 * @param keys Filled with the key indices (at most `NUM_KEYS`)
 *
 * @return Number of keys written
 */
uint32_t analog_column_keys(uint32_t column, uint8_t *keys);

/**
 * @brief How many times a column has been converted (wraps around)
 *
 * The ADC interrupt counts it up right after the column's readings are in
 * `analog_read`.
 *
 * @param column Column index
 *
 * @return Conversion count
 */
uint32_t analog_column_seq(uint32_t column);

/**
 * @brief When a column was last converted
 *
 * @param column Column index
 *
 * @return `board_cycle_count()` when its readings went in
 */
uint32_t analog_column_cycles(uint32_t column);
#endif

#if defined(ANALOG_HAS_COLUMN_HOOK)
/**
 * @brief Work on the columns read so far (src/matrix.c)
 *
 * A driver that reads the columns itself in `analog_task` (Soul AT32 on the
 * MAD Light 60 HE) calls it while the next column settles, so the CPU works
 * instead of waiting. The driver still waits out what is left of the settle
 * time afterwards. Does nothing while the matrix calibrates.
 *
 * @return None
 */
void matrix_column_hook(void);
#endif

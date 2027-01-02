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
// Key Matrix Configuration
//--------------------------------------------------------------------+

#if !defined(MATRIX_CALIBRATION_DURATION)
// Duration of the calibration process in milliseconds
#define MATRIX_CALIBRATION_DURATION 500
#endif

#if !defined(MATRIX_EMA_ALPHA_EXPONENT)
// Exponent of the alpha parameter of the exponential moving average (EMA)
// filter used to smooth the ADC values, for analog drivers without a frame
// counter (the filter then runs on every call of `matrix_scan`). Higher values
// will result in smoother but slower changes in the filtered ADC values. The
// alpha parameter is used in the formula: y_n = alpha * x_n + (1 - alpha) *
// y_{n-1}. The filter keeps 4 fractional bits, so it settles on the input from
// both sides.
#define MATRIX_EMA_ALPHA_EXPONENT 4
#endif

// MATRIX_LOOP_FAST_DELTA (off unless a keyboard sets it): without a frame
// counter, a new reading this many ADC counts or more away from the filtered
// value takes alpha 3/4 for that scan (the Soul AT32 builds, config.h)

#if !defined(MATRIX_FRAME_EMA_EXPONENT)
// With an analog driver that counts its frames (`ANALOG_HAS_FRAME_COUNT`) the
// filter runs once per new ADC frame (every key read once more), with alpha =
// 1 / 2^n. 1/2 per frame is about as smooth as 1/16 per main loop pass was
// (the loop ran about 13 times per frame), without the lag depending on how
// fast the loop runs.
#define MATRIX_FRAME_EMA_EXPONENT 1
#endif

#if !defined(MATRIX_FRAME_EMA_FAST_DELTA)
// A new reading this many ADC counts or more away from the filtered value is
// a key moving fast: alpha 3/4 for that frame instead (noise is a few counts)
#define MATRIX_FRAME_EMA_FAST_DELTA 24
#endif

#if !defined(MATRIX_SPIKE_DELTA)
// Spike gate: a raw reading more than this many ADC counts off the straight
// line through the key's last two readings is replaced by the median of the
// last three (a single wild reading never reaches the filter). Smooth key
// travel at any speed passes with no delay.
#define MATRIX_SPIKE_DELTA 16
#endif

#if !defined(MATRIX_COLUMN_MAX_AGE_US)
// Work by column: a column's readings are taken as read when the ADC
// converted them, unless that was this long ago or more (then: now)
#define MATRIX_COLUMN_MAX_AGE_US 5000
#endif

#if !defined(MATRIX_CALIBRATION_EPSILON)
// Minimum change in ADC values required to update the calibration values. This
// is used to mitigate the inconsistency of the Hall effect sensors.
#define MATRIX_CALIBRATION_EPSILON 5
#endif

//--------------------------------------------------------------------+
// Rest calibration
//--------------------------------------------------------------------+

// What is known of a key's rest (matrix.c rest_is). Rest-trust reads these.
#define MATRIX_REST_MOVED 1
#define MATRIX_REST_HELD 2

#if !defined(MATRIX_BOOT_HELD_MARGIN)
// After the boot calibration, a key whose rest value is this many ADC counts
// above the median rest of all keys is taken as held at plug-in: it starts
// from the median instead (and is still pressed while held)
#define MATRIX_BOOT_HELD_MARGIN 60
#endif

#if !defined(MATRIX_BOOT_HELD_MAX_KEYS)
// More keys than this above the median is not a few held keys but sensors
// that rest at different levels: then every key keeps its own value
#define MATRIX_BOOT_HELD_MAX_KEYS 8
#endif

#if !defined(MATRIX_BOOT_HELD_CONFIRM_MS)
// A key taken as held at plug-in that stays still this long without coming
// down is resting there after all: its rest value becomes that level
#define MATRIX_BOOT_HELD_CONFIRM_MS 3000
#endif

#if !defined(MATRIX_BOOT_HELD_FAR)
// ... one this many counts down or more is most likely a finger that does not
// move: only after MATRIX_STUCK_WINDOWS
#define MATRIX_BOOT_HELD_FAR 150
#endif

#if !defined(MATRIX_REST_TRACK_INTERVAL)
// Rest tracking: every this many milliseconds, a key that has been still near
// its rest (not pressed, distance below `MATRIX_REST_TRACK_MAX_DISTANCE`, the
// filtered value within `MATRIX_REST_STILL_RANGE` counts) for at least
// `MATRIX_REST_STILL_MS` moves its rest value 1 count toward the filtered
// value (temperature, magnet and supply drift)
#define MATRIX_REST_TRACK_INTERVAL 100
#endif

#if !defined(MATRIX_REST_STILL_MS)
#define MATRIX_REST_STILL_MS 200
#endif

#if !defined(MATRIX_REST_STILL_RANGE)
#define MATRIX_REST_STILL_RANGE 6
#endif

#if !defined(MATRIX_REST_TRACK_MAX_DISTANCE)
#define MATRIX_REST_TRACK_MAX_DISTANCE 10
#endif

#if !defined(MATRIX_REST_TRACK_MARGIN)
// The rest value moves up only when the filtered value stays more than this
// many counts above it, and down only when it stays below it (the boot
// calibration also puts the rest at the low edge of the noise)
#define MATRIX_REST_TRACK_MARGIN 2
#endif

#if !defined(MATRIX_REST_ACTIVE_HOLD_WINDOWS)
// Rest tracking does not move a key's rest up while the key is in a Rapid
// Trigger / Intent Trigger press state, for at most this many tracking
// windows after its last press (250 x 100 ms = 25 s)
#define MATRIX_REST_ACTIVE_HOLD_WINDOWS 250
#endif

#if !defined(MATRIX_REST_TRACK_UP_LIMIT)
// How far (ADC counts) the rest value may move up from its boot value; a
// finger resting on a key must not become its rest
#define MATRIX_REST_TRACK_UP_LIMIT 10
#endif

#if !defined(MATRIX_LOST_MS)
// (MATRIX_COMMON_MODE) Three quarters of all keys off their rest by the same
// amount for this long: the sensors' supply, not fingers
#define MATRIX_LOST_MS 40
#endif

#if !defined(MATRIX_REBASE_AT)
// (MATRIX_COMMON_MODE) A common movement of this many counts or more for this
// many rest tracking windows goes into the keys' rest values
#define MATRIX_REBASE_AT 48
#define MATRIX_REBASE_WINDOWS 10
// ... and for this many windows after, a still key up to this many counts off
// takes its reading as its rest
#define MATRIX_REBASE_SETTLE 6
#define MATRIX_REBASE_LEFT 96
// ... and one that went this many counts within a window or two is a jump: a
// key may have been left with some of it
#define MATRIX_JUMP 24
#endif

#if !defined(MATRIX_STUCK_WINDOWS)
// (MATRIX_COMMON_MODE) Rest tracking windows a key stands in one place part of
// the way down before that is taken as its rest: its readings within
// MATRIX_STUCK_RANGE counts, their middle within MATRIX_STUCK_NEAR
#define MATRIX_STUCK_WINDOWS 250
#define MATRIX_STUCK_RANGE 40
#define MATRIX_STUCK_NEAR 16
#endif

//--------------------------------------------------------------------+
// Bottom-out calibration
//--------------------------------------------------------------------+

#if !defined(MATRIX_BOTTOM_OUT_SETTLE_FRAMES)
// The bottom-out value only grows from settled readings: the filtered value
// at least `MATRIX_CALIBRATION_EPSILON` past it and the raw reading within
// `MATRIX_BOTTOM_OUT_SETTLE_DELTA` counts of the filtered value for this many
// frames in a row, on two presses (see matrix.c), so one slam (a short
// overshoot) or one odd press cannot change the travel.
#define MATRIX_BOTTOM_OUT_SETTLE_FRAMES 8
#endif

#if !defined(MATRIX_BOTTOM_OUT_SETTLE_DELTA)
#define MATRIX_BOTTOM_OUT_SETTLE_DELTA 6
#endif

#if !defined(MATRIX_MIN_SAVED_THRESHOLD)
// A saved per-key bottom-out threshold below this is ignored (the keyboard's
// initial threshold is used instead)
#define MATRIX_MIN_SAVED_THRESHOLD 100
#endif

#if !defined(MATRIX_INACTIVITY_TIMEOUT)
// Inactivity timeout in milliseconds. The bottom-out thresholds learned since
// the last save are saved once no key has been pressed for this duration.
#define MATRIX_INACTIVITY_TIMEOUT 30000
#endif

#if !defined(MATRIX_SAVE_MIN_INTERVAL)
// At most one automatic threshold save per this many milliseconds
#define MATRIX_SAVE_MIN_INTERVAL 300000
#endif

#if !defined(MATRIX_SAVE_MIN_CHANGE)
// A learned threshold is saved only when it differs from the saved one by at
// least this many ADC counts
#define MATRIX_SAVE_MIN_CHANGE 8
#endif

//--------------------------------------------------------------------+
// Key Matrix
//--------------------------------------------------------------------+

typedef enum {
  KEY_DIR_INACTIVE = 0,
  KEY_DIR_DOWN,
  KEY_DIR_UP,
} key_dir_t;

// Key state
typedef struct {
  // Filtered ADC value
  uint16_t adc_filtered;
  // ADC value when the key is fully released
  uint16_t adc_rest_value;
  // ADC value when the key is fully pressed
  uint16_t adc_bottom_out_value;

  // Key travel distance (0-255)
  uint8_t distance;
  // Last extremum point of the key travel distance (0-255)
  uint8_t extremum;
  // Current key travel direction
  uint8_t key_dir;
  // Whether the key is pressed
  bool is_pressed;
} key_state_t;

// Key matrix
extern key_state_t key_matrix[NUM_KEYS];
#if defined(MATRIX_QUIET_KEYS)
// A bit per key pressed now (key_matrix[].is_pressed), so that the main loop
// need not look at every key (r7)
extern uint32_t matrix_pressed[(NUM_KEYS + 31) / 32];
#endif
#if defined(MATRIX_LIVE)
// The key is being worked on with a reading taken between the scans (round 8
// "Live read" in matrix.c), not on its turn
extern bool matrix_live_pass;
#endif
#if defined(MATRIX_LIVE_POLL)
// From the main loop, in the middle of something long: the live readings that
// have come in are worked on, and a key that changed goes to the PC
void matrix_live_poll(void);
#endif
#if defined(SA_CHAIN)
// No key is pressed or on its way (soul_at32.c measures its settle then)
bool matrix_still(void);
#endif

//--------------------------------------------------------------------+
// Key Matrix API
//--------------------------------------------------------------------+

/**
 * @brief Initialize the key matrix module
 *
 * @return None
 */
void matrix_init(void);

/**
 * @brief Restart the calibration process
 *
 * This function will block until the calibration process is complete.
 *
 * @param reset_bottom_out_threshold Whether to reset the saved bottom-out
 * threshold as well
 *
 * @return None
 */
void matrix_recalibrate(bool reset_bottom_out_threshold);

#if defined(ANALOG_HAS_KEY_RELEASE)
/**
 * @brief Let go of one key: its readings have stopped coming (a silent
 * reader). It presses again like any new press once they are back
 */
void matrix_release_key(uint8_t key);

/**
 * @brief The driver has turned a key's readings round (4095 - reading): turn
 * its rest round with them
 */
void matrix_mirror_key(uint8_t key);

/**
 * @brief A key's rest was measured while it was down, and it has been let go:
 * start it again with this reading as its rest
 */
void matrix_rest_here(uint8_t key, uint16_t rest);
#endif

// Rest records rest-trust reads: the saved rest, travel from matrix_distance
// (0 when the reading is inside the noise floor, as the key path treats rest),
// and the MATRIX_REST_HELD / MATRIX_REST_MOVED bits.
uint16_t matrix_key_rest(uint8_t key);
uint8_t matrix_key_travel(uint8_t key);
uint8_t matrix_key_rest_is(uint8_t key);
// Keys the board really has. Slots past this read a flat 0 and are not keys.
uint32_t matrix_key_count(void);

/**
 * @brief Update the key matrix to reflect the current state of the keys
 *
 * With an analog driver that counts its frames, this does nothing (and
 * returns false) until the ADC has finished a new frame, so the filter, the
 * key states and everything timed from them move once per frame.
 *
 * @return Whether a new ADC frame was processed
 */
bool matrix_scan(void);

/**
 * @brief Disable Rapid Trigger of a key
 *
 * This function is used by the advanced keys that override the Rapid Trigger
 * settings e.g. Dynamic Keystroke.
 *
 * @param key Key index
 * @param disable Whether to disable Rapid Trigger
 *
 * @return None
 */
void matrix_disable_rapid_trigger(uint8_t key, bool disable);

#if defined(MATRIX_BOTTOM_CAPTURE_MS)
// As command 0xD6's in [1]
enum { MATRIX_CAPTURE_READ, MATRIX_CAPTURE_START, MATRIX_CAPTURE_STOP };
/**
 * @brief "Check my keys" (2.10): for MATRIX_BOTTOM_CAPTURE_MS from its start
 * each key's bottom-out value is its deepest settled reading, lower than
 * before or higher (within 60-200 % of its travel at the start)
 *
 * READ (r9): the program reads the numbers of every key. The second time after
 * a start is its result: what the check changed stays, is saved like a
 * learned one (once no key has been pressed for 30 s), and the check is over.
 * STOP (r9; the same at its end, when USB goes and at a new start): every key
 * it changed gets back the travel it had, and nothing is saved.
 *
 * @param op What to do
 *
 * @return None
 */
void matrix_bottom_capture(uint32_t op);
#endif

#if defined(BOOTMAGIC_KEY)
/**
 * @brief Bootmagic Lite: enter the bootloader if `BOOTMAGIC_KEY` is held
 *
 * Call after `matrix_init`. The rest calibration takes a held key as its rest,
 * so this compares the filtered ADC level with `BOOTMAGIC_MIN_ADC` instead.
 *
 * @return None
 */
void matrix_bootmagic(void);
#endif

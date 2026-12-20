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

#include "matrix.h"

#include "distance.h"
#include "eeconfig.h"
#include "hardware/hardware.h"
#include "lib/bitmap.h"
#include "soul.h"

__attribute__((always_inline)) static inline uint16_t
matrix_analog_read(uint8_t key) {
#if defined(MATRIX_INVERT_ADC_VALUES)
  return ADC_MAX_VALUE - analog_read(key);
#else
  return analog_read(key);
#endif
}

/**
 * @brief Bottom-out threshold (ADC counts from rest to bottom-out) of a key
 *
 * The saved per-key threshold when there is one, else the keyboard's initial
 * threshold. (Taking the larger of the two kept keys with less travel than
 * the initial threshold from ever reaching full distance.)
 */
__attribute__((always_inline)) static inline uint16_t
matrix_bottom_out_threshold(uint8_t key) {
  const uint16_t saved = eeconfig->bottom_out_threshold[key];
  return (saved >= MATRIX_MIN_SAVED_THRESHOLD && saved <= ADC_MAX_VALUE)
             ? saved
             : eeconfig->calibration.initial_bottom_out_threshold;
}

__attribute__((always_inline)) static inline uint16_t
matrix_bottom_out_value(uint8_t key, uint16_t rest_value) {
  return (uint16_t)M_MIN((uint32_t)rest_value + matrix_bottom_out_threshold(key),
                         ADC_MAX_VALUE);
}

key_state_t key_matrix[NUM_KEYS];

#if defined(SOUL_SETTINGS_OFFSET)
intent_state_t intent_state[NUM_KEYS];
// When each Rapid Trigger press (not Intent Trigger) started: the hold guard
static uint32_t rt_down_us[NUM_KEYS];
#endif

// Bitmap for tracking which keys have Rapid Trigger disabled
static bitmap_t rapid_trigger_disabled[] = MAKE_BITMAP(NUM_KEYS);

// Fractional part of the filter, 1/16 counts: the filter's state is
// `adc_filtered * 16 + ema_frac` (-8..7), so `adc_filtered` stays the rounded
// 12-bit value and the filter still settles exactly on its input
static int8_t ema_frac[NUM_KEYS];
// Rest value after the boot calibration: rest tracking stays near it
static uint16_t boot_rest[NUM_KEYS];
// Lowest / highest filtered value in the current rest tracking window
static uint16_t window_min[NUM_KEYS];
static uint16_t window_max[NUM_KEYS];
// Keys that were pressed at some point of the current window
static bitmap_t window_pressed[] = MAKE_BITMAP(NUM_KEYS);
// Rest tracking windows in a row a key has been still
static uint8_t still_windows[NUM_KEYS];
// Keys in a Rapid Trigger / Intent Trigger press state (down, or let go and
// not back at the top yet) at some point of the current window, and the
// windows since each key was last pressed (up to 255)
// (SOUL_LEAN, a build short of flash: left out)
#if !defined(SOUL_LEAN)
#define MATRIX_REST_PAUSE 1
static bitmap_t window_active[] = MAKE_BITMAP(NUM_KEYS);
static uint8_t windows_since_press[NUM_KEYS];
#endif
// Frames in a row a key has read settled past its bottom-out value
static uint8_t bottom_settle[NUM_KEYS];
// Keys whose bottom-out value has grown since the boot calibration
static bitmap_t bottom_learned[] = MAKE_BITMAP(NUM_KEYS);
// Keys taken as held at plug-in (rest set to the median of all keys)
static bitmap_t boot_held[] = MAKE_BITMAP(NUM_KEYS);
// Spike gate: the raw readings of the last two frames
static uint16_t raw_prev[NUM_KEYS];
static uint16_t raw_prev2[NUM_KEYS];
// Bottom-out learning: keys more than half way down (a press in progress),
// the most a settled reading of the current press went past the bottom-out
// value, and the same for the last press that went past it
static bitmap_t deep_press[] = MAKE_BITMAP(NUM_KEYS);
// ... and the current press settled at the bottom-out value (not past it)
static bitmap_t deep_at_bottom[] = MAKE_BITMAP(NUM_KEYS);
static uint16_t deep_now[NUM_KEYS];
static uint16_t deep_last[NUM_KEYS];

#if defined(ANALOG_HAS_FRAME_COUNT)
// Last ADC frame the matrix has worked on
static uint32_t last_frame;
#endif

#if defined(MATRIX_NOISE_FLOOR)
// The board's own noise (Soul AT32): how far above its rest value a key's
// filtered reading went while the keyboard calibrated with every key at
// rest, doubled, plus MATRIX_NOISE_FLOOR counts. A reading inside it is at
// rest (distance 0) whatever the settings ask for: no actuation point,
// Intent Trigger or Lowest point can sit in the noise, and a Continuous
// Rapid Trigger key that a wobble pressed comes back to the top and lets go
// (otherwise the hold guard keeps it down: a phantom hold).
static uint8_t noise_floor[NUM_KEYS];
// ... at most this many counts (a key held at plug-in moves in calibration)
#define MATRIX_NOISE_FLOOR_MAX 32
#endif
#if defined(MATRIX_COMMON_MODE)
// Every sensor moving the same way at once is not a key (the sensors'
// supply sagging with the LED current, USB load, temperature): the median of
// (reading - rest) over the keys at rest, x16, taken off every reading
static int32_t cm16;
static int16_t cm_dev[NUM_KEYS];
static uint8_t cm_n;
#endif
// Start of the current rest tracking window (ms)
static uint32_t window_start;
// Last time a key was pressed (ms)
static uint32_t last_active;
// Last automatic threshold save (ms), and whether there was one
static uint32_t last_save;
static bool saved_once;
// A bottom-out value grew since the last automatic save
static bool save_pending;

// Frames the boot calibration lets the filter settle before taking the rest
#define MATRIX_CALIBRATION_WARMUP_FRAMES 16

#define MATRIX_REST_STILL_WINDOWS                                              \
  M_DIV_CEIL(MATRIX_REST_STILL_MS, MATRIX_REST_TRACK_INTERVAL)
#define MATRIX_BOOT_HELD_CONFIRM_WINDOWS                                       \
  M_DIV_CEIL(MATRIX_BOOT_HELD_CONFIRM_MS, MATRIX_REST_TRACK_INTERVAL)

_Static_assert(MATRIX_REST_STILL_WINDOWS < 255 &&
                   MATRIX_BOOT_HELD_CONFIRM_WINDOWS < 255,
               "Rest tracking times too long for the window count");

/**
 * @brief Whether the ADC has finished a frame the matrix has not seen yet
 *
 * Takes the frame (the next call returns false until the next frame). Drivers
 * without a frame counter: always true.
 */
static bool matrix_take_frame(void) {
#if defined(ANALOG_HAS_FRAME_COUNT)
  const uint32_t frame = analog_frame_count();
  if (frame == last_frame)
    return false;
  last_frame = frame;
#endif
  return true;
}

/**
 * @brief Start a key's filter at a reading
 */
static void matrix_filter_seed(uint32_t key, uint16_t raw) {
  key_matrix[key].adc_filtered = raw;
  ema_frac[key] = 0;
  raw_prev[key] = raw_prev2[key] = raw;
}

/**
 * @brief Throw out a single wild reading before it reaches the filter
 *
 * A reading that continues the key's last two (a straight line, so a key
 * moving at any steady speed) within `MATRIX_SPIKE_DELTA` counts goes
 * through as it is, with no delay. Anything else (one frame far off, in
 * either direction) is replaced by the median of the last three readings: a
 * lone spike or dip never reaches the filter, a real jump gets through one
 * frame later. Costs nothing on a smooth press; on a key that jumps from
 * still to more than `MATRIX_SPIKE_DELTA` counts per frame, one frame.
 *
 * @param key Key index
 * @param raw New reading
 *
 * @return Reading to filter
 */
static uint16_t matrix_spike_gate(uint32_t key, uint16_t raw) {
  const int32_t p1 = raw_prev[key], p2 = raw_prev2[key];
  raw_prev2[key] = (uint16_t)p1;
  raw_prev[key] = raw;
  const int32_t off = (int32_t)raw - (2 * p1 - p2);
  if (off <= MATRIX_SPIKE_DELTA && off >= -MATRIX_SPIKE_DELTA)
    return raw;
  // Median of three
  const int32_t lo = M_MIN(p1, p2), hi = M_MAX(p1, p2);
  return (uint16_t)((int32_t)raw < lo ? lo : (int32_t)raw > hi ? hi : raw);
}

/**
 * @brief Run a key's EMA filter on a new reading
 *
 * Fixed point with 4 fractional bits; every step is rounded away from zero
 * (and never past the input), so the filter reaches its input from above and
 * from below (the old integer filter stopped up to 15 counts short when
 * coming from below).
 *
 * @return The new reading minus the new filtered value (ADC counts)
 */
static int32_t matrix_filter(uint32_t key, uint16_t raw) {
  int32_t acc = (int32_t)key_matrix[key].adc_filtered * 16 + ema_frac[key];
  const int32_t err = ((int32_t)raw << 4) - acc;
  const uint32_t mag = (uint32_t)(err < 0 ? -err : err);
  uint32_t step;
#if defined(ANALOG_HAS_FRAME_COUNT)
  if (mag >= (uint32_t)MATRIX_FRAME_EMA_FAST_DELTA << 4)
    // Moving fast: alpha 3/4
    step = mag - (mag >> 2);
  else
    step = (mag + (1u << MATRIX_FRAME_EMA_EXPONENT) - 1) >>
           MATRIX_FRAME_EMA_EXPONENT;
#else
  step = (mag + (1u << MATRIX_EMA_ALPHA_EXPONENT) - 1) >>
         MATRIX_EMA_ALPHA_EXPONENT;
#endif
  acc += err < 0 ? -(int32_t)step : (int32_t)step;
  if (acc < 0)
    acc = 0;
  else if (acc > (int32_t)ADC_MAX_VALUE << 4)
    acc = (int32_t)ADC_MAX_VALUE << 4;

  const uint16_t filtered = (uint16_t)((acc + 8) >> 4);
  key_matrix[key].adc_filtered = filtered;
  ema_frac[key] = (int8_t)(acc - (int32_t)filtered * 16);
  return (int32_t)raw - filtered;
}

/**
 * @brief Move a key's rest value, its bottom-out value with it (same travel)
 */
static void matrix_move_rest(uint32_t key, uint16_t rest) {
  const uint16_t old = key_matrix[key].adc_rest_value;
  const uint16_t bottom = key_matrix[key].adc_bottom_out_value;
  const uint16_t span = bottom > old ? (uint16_t)(bottom - old) : 0;
  key_matrix[key].adc_rest_value = rest;
  key_matrix[key].adc_bottom_out_value =
      (uint16_t)M_MIN((uint32_t)rest + span, ADC_MAX_VALUE);
}

/**
 * @brief Learn a key's bottom-out value from settled readings
 *
 * A reading counts when the key has read settled at least
 * `MATRIX_CALIBRATION_EPSILON` past the bottom-out value for
 * `MATRIX_BOTTOM_OUT_SETTLE_FRAMES` frames (the short overshoot of a slammed
 * key never does). Each press remembers how far past it went. The value only
 * grows once two presses have both gone past it, by half of the smaller of
 * the two: one press with the stem flexed (or anything else odd) can no
 * longer stretch the key's travel for good, and so make it fire deeper than
 * set. A travel that is too short instead (the key reads deeper than it is,
 * the misclick side) is still corrected within a few presses.
 */
static void matrix_learn_bottom_out(uint32_t key, int32_t err) {
  const uint16_t filtered = key_matrix[key].adc_filtered;
  const uint16_t rest = key_matrix[key].adc_rest_value;
  const uint16_t bottom = key_matrix[key].adc_bottom_out_value;
  const uint16_t span = bottom > rest ? (uint16_t)(bottom - rest) : 0;

  if (!bitmap_get(deep_press, key)) {
    // A press starts half way down
    if (filtered > rest + span / 2) {
      bitmap_set(deep_press, key, true);
      bitmap_set(deep_at_bottom, key, false);
      deep_now[key] = 0;
    }
    bottom_settle[key] = 0;
    return;
  }
  if (filtered < rest + span / 4) {
    // The press is over
    bitmap_set(deep_press, key, false);
    bottom_settle[key] = 0;
    const uint16_t now = deep_now[key];
    if (!now) {
      // A press that bottomed out where expected: an earlier deeper one was
      // the odd one out
      if (bitmap_get(deep_at_bottom, key))
        deep_last[key] = 0;
      return;
    }
    const uint16_t last = deep_last[key];
    if (!last) {
      // The first press past the bottom-out value: wait for a second one
      deep_last[key] = now;
      return;
    }
    const uint16_t step = (uint16_t)M_MAX(M_MIN(now, last) >> 1, 1);
    key_matrix[key].adc_bottom_out_value =
        (uint16_t)M_MIN((uint32_t)bottom + step, ADC_MAX_VALUE);
    // Measured from the new value
    deep_last[key] = now > step ? (uint16_t)(now - step) : 0;
    bitmap_set(bottom_learned, key, true);
    save_pending = true;
    return;
  }

  if (filtered + MATRIX_CALIBRATION_EPSILON < bottom ||
      err > MATRIX_BOTTOM_OUT_SETTLE_DELTA ||
      err < -MATRIX_BOTTOM_OUT_SETTLE_DELTA) {
    bottom_settle[key] = 0;
    return;
  }
  if (bottom_settle[key] < MATRIX_BOTTOM_OUT_SETTLE_FRAMES) {
    bottom_settle[key]++;
    return;
  }
  if (filtered < bottom + MATRIX_CALIBRATION_EPSILON)
    // Settled at the bottom-out value
    bitmap_set(deep_at_bottom, key, true);
  else
    // Settled past it
    deep_now[key] = (uint16_t)M_MAX(deep_now[key], filtered - bottom);
}

#if defined(ANALOG_HAS_REST_HINT)
// Each key against its own rest from the board's set-up (the key finder's
// reading), after the shift every key shares (settle time, supply,
// temperature): sensors on such boards rest further apart than the margin
#define MATRIX_REST_HINT(i) ((int32_t)analog_rest_hint((uint8_t)(i)))
typedef int16_t matrix_rest_d_t;
#else
#define MATRIX_REST_HINT(i) 0
typedef uint16_t matrix_rest_d_t;
#endif

/**
 * @brief Keys held at plug-in: compare every rest value with the median
 *
 * A key whose boot rest value is more than `MATRIX_BOOT_HELD_MARGIN` above
 * the median of all keys was most likely held while the keyboard started: it
 * starts from the median (so it is pressed while still held and has its full
 * travel once let go). Readings at the very ends of the ADC range (keys with
 * no sensor) are left out. With more than `MATRIX_BOOT_HELD_MAX_KEYS` such
 * keys the sensors simply rest at different levels and nothing changes.
 */
static void matrix_find_held_keys(void) {
  // Rest values (minus the hint, where there is one), sorted
  matrix_rest_d_t sorted[NUM_KEYS];
  uint32_t n = 0;
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    const uint16_t rest = key_matrix[i].adc_rest_value;
    if (rest < 64 || rest > ADC_MAX_VALUE - 64)
      continue;
    const matrix_rest_d_t d =
        (matrix_rest_d_t)((int32_t)rest - MATRIX_REST_HINT(i));
    // Insertion sort
    uint32_t j = n++;
    while (j > 0 && sorted[j - 1] > d) {
      sorted[j] = sorted[j - 1];
      j--;
    }
    sorted[j] = d;
  }
  if (n < 4)
    return;
  const matrix_rest_d_t median = sorted[n / 2];

  uint32_t held = 0;
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    const uint16_t rest = key_matrix[i].adc_rest_value;
    if (rest <= ADC_MAX_VALUE - 64 &&
        rest - MATRIX_REST_HINT(i) > median + MATRIX_BOOT_HELD_MARGIN)
      held++;
  }
  if (held == 0 || held > MATRIX_BOOT_HELD_MAX_KEYS)
    return;

  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    const uint16_t rest = key_matrix[i].adc_rest_value;
    if (rest <= ADC_MAX_VALUE - 64 &&
        rest - MATRIX_REST_HINT(i) > median + MATRIX_BOOT_HELD_MARGIN) {
      const uint16_t to = (uint16_t)(MATRIX_REST_HINT(i) + median);
      key_matrix[i].adc_rest_value = to;
      key_matrix[i].adc_bottom_out_value = matrix_bottom_out_value(i, to);
      boot_rest[i] = to;
      bitmap_set(boot_held, i, true);
    }
  }
}

/**
 * @brief Rest tracking for one key at the end of a window
 */
static void matrix_track_rest(uint32_t key) {
  const uint16_t lo = window_min[key], hi = window_max[key];
  if (lo > hi)
    // No frame in this window
    return;
#if defined(MATRIX_REST_PAUSE)
  if (bitmap_get(window_pressed, key))
    windows_since_press[key] = 0;
  else if (windows_since_press[key] < 255)
    windows_since_press[key]++;
#endif
  const uint16_t rest = key_matrix[key].adc_rest_value;
  const bool held = bitmap_get(boot_held, key);
  // A key held at plug-in counts as still while it does not move, pressed or
  // not: it may be resting there after all
  const bool still =
      hi - lo <= MATRIX_REST_STILL_RANGE &&
      (held ||
       (!bitmap_get(window_pressed, key) &&
        adc_to_distance(hi, rest, key_matrix[key].adc_bottom_out_value) <
            MATRIX_REST_TRACK_MAX_DISTANCE));
  if (!still) {
    still_windows[key] = 0;
    return;
  }
  if (still_windows[key] < 255)
    still_windows[key]++;

  if (held) {
    if (still_windows[key] >= MATRIX_BOOT_HELD_CONFIRM_WINDOWS &&
        lo > rest + MATRIX_REST_TRACK_MARGIN) {
      // Still there after all this time: that is where this key rests
      matrix_move_rest(key, lo);
      boot_rest[key] = lo;
      bitmap_set(boot_held, key, false);
      return;
    }
    if (still_windows[key] >= MATRIX_REST_STILL_WINDOWS &&
        lo <= rest + MATRIX_REST_TRACK_MARGIN)
      // Let go: from now on an ordinary key
      bitmap_set(boot_held, key, false);
  }
  if (still_windows[key] < MATRIX_REST_STILL_WINDOWS)
    return;

  if (lo > rest + MATRIX_REST_TRACK_MARGIN) {
    // Not while the key is in a press: a finger hovering on it after a Rapid
    // Trigger let-go is not where it rests, and taking it as rest made the
    // key less sensitive the longer you played (2.10, Leiifa's "pause drift
    // during active RT"). Only for so long after the last press, so a key
    // whose rest really moved cannot keep itself from ever following it.
#if defined(MATRIX_REST_PAUSE)
    if (bitmap_get(window_active, key) &&
        windows_since_press[key] < MATRIX_REST_ACTIVE_HOLD_WINDOWS) {
      still_windows[key] = 0;
      return;
    }
#endif
    // Up, 1 count at a time and only a little above the boot value
    if (rest < boot_rest[key] + MATRIX_REST_TRACK_UP_LIMIT)
      matrix_move_rest(key, rest + 1);
  } else if (hi < rest) {
    // Down: 1 count, or a quarter of the way after a large drop. No limit:
    // a still key reading below its rest means the rest is too high (a key
    // held at plug-in and taken as resting there, then let go), and every
    // count too high is travel the key loses
    const uint16_t step = (uint16_t)M_MAX((rest - hi) >> 2, 1);
    matrix_move_rest(key, (uint16_t)(rest - step));
  }
}

/**
 * @brief Save the learned bottom-out thresholds once the keyboard is idle
 *
 * The same values (bottom-out minus rest) as the save threshold command
 * writes, for the keys that have learned theirs; at most every
 * `MATRIX_SAVE_MIN_INTERVAL` and only after no key has been pressed for
 * `MATRIX_INACTIVITY_TIMEOUT`, and only when a threshold changed by at least
 * `MATRIX_SAVE_MIN_CHANGE`.
 */
static void matrix_autosave(uint32_t now) {
  if (!save_pending || now - last_active < MATRIX_INACTIVITY_TIMEOUT ||
      (saved_once && now - last_save < MATRIX_SAVE_MIN_INTERVAL))
    return;
  save_pending = false;

  uint16_t bottom_out_threshold[NUM_KEYS];
  bool changed = false;
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    bottom_out_threshold[i] = eeconfig->bottom_out_threshold[i];
    const uint16_t rest = key_matrix[i].adc_rest_value;
    const uint16_t bottom = key_matrix[i].adc_bottom_out_value;
    if (!bitmap_get(bottom_learned, i) || bottom <= rest)
      continue;
    const uint16_t learned = bottom - rest;
    const uint16_t saved = bottom_out_threshold[i];
    if (learned >= saved + MATRIX_SAVE_MIN_CHANGE ||
        learned + MATRIX_SAVE_MIN_CHANGE <= saved) {
      bottom_out_threshold[i] = learned;
      changed = true;
    }
  }
  if (changed && EECONFIG_WRITE(bottom_out_threshold, bottom_out_threshold)) {
    last_save = now;
    saved_once = true;
  }
}

/**
 * @brief Rest tracking and the automatic threshold save, once per frame
 */
static void matrix_track(uint32_t now) {
  bool any_pressed = false;
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    const uint16_t filtered = key_matrix[i].adc_filtered;
    if (filtered < window_min[i])
      window_min[i] = filtered;
    if (filtered > window_max[i])
      window_max[i] = filtered;
    if (key_matrix[i].is_pressed) {
      bitmap_set(window_pressed, i, true);
      any_pressed = true;
    }
#if defined(MATRIX_REST_PAUSE)
    if (key_matrix[i].key_dir != KEY_DIR_INACTIVE
#if defined(SOUL_SETTINGS_OFFSET)
        || intent_state[i].phase != INTENT_IDLE
#endif
    )
      bitmap_set(window_active, i, true);
#endif
  }
  if (any_pressed)
    last_active = now;

  if (now - window_start >= MATRIX_REST_TRACK_INTERVAL) {
    window_start = now;
    for (uint32_t i = 0; i < NUM_KEYS; i++) {
#if defined(MATRIX_NOISE_FLOOR) && defined(SOUL_SETTINGS_OFFSET)
      // The noise measured at rest since (raw readings, standard deviation
      // x10): the filtered reading wanders about 1.2 of it above its rest
      // over hours (the filter takes ~1/5 of white noise; rest is its low
      // edge). The floor only grows.
      const uint32_t f =
          soul_noise_sd10(&soul_noise[i]) * 12u / 100u + MATRIX_NOISE_FLOOR;
      if (f > noise_floor[i])
        noise_floor[i] = (uint8_t)M_MIN(f, MATRIX_NOISE_FLOOR_MAX);
#endif
      matrix_track_rest(i);
      window_min[i] = UINT16_MAX;
      window_max[i] = 0;
      bitmap_set(window_pressed, i, false);
#if defined(MATRIX_REST_PAUSE)
      bitmap_set(window_active, i, false);
#endif
    }
  }
  matrix_autosave(now);
}

static void matrix_columns_init(void);

void matrix_init(void) { matrix_recalibrate(false); }

void matrix_recalibrate(bool reset_bottom_out_threshold) {
  if (reset_bottom_out_threshold) {
    uint16_t bottom_out_threshold[NUM_KEYS] = {0};
    EECONFIG_WRITE(bottom_out_threshold, bottom_out_threshold);
  }

  // Every rest value starts at the top of the ADC range and only comes down,
  // so a sensor resting higher than a fixed guess can never look pressed
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    key_matrix[i].adc_filtered = ADC_MAX_VALUE;
    ema_frac[i] = 0;
    key_matrix[i].adc_rest_value = ADC_MAX_VALUE;
    key_matrix[i].adc_bottom_out_value = ADC_MAX_VALUE;
    key_matrix[i].distance = 0;
    key_matrix[i].extremum = 0;
    key_matrix[i].key_dir = KEY_DIR_INACTIVE;
    key_matrix[i].is_pressed = false;
    window_min[i] = UINT16_MAX;
    window_max[i] = 0;
    still_windows[i] = 0;
    bottom_settle[i] = 0;
    bitmap_set(window_pressed, i, false);
#if defined(MATRIX_REST_PAUSE)
    bitmap_set(window_active, i, false);
    windows_since_press[i] = 0;
#endif
    bitmap_set(bottom_learned, i, false);
    bitmap_set(boot_held, i, false);
    bitmap_set(deep_press, i, false);
    deep_now[i] = deep_last[i] = 0;
  }

#if defined(MATRIX_COMMON_MODE)
  cm16 = 0;
  cm_n = 0;
#endif
  // We only calibrate the rest value: the lowest filtered value once the
  // filter has settled, the low edge of the noise (rest tracking keeps it
  // there). The bottom-out value will be updated during the scan process.
  uint32_t frames = 0;
  matrix_take_frame();
  const uint32_t calibration_start = timer_read();
  while (timer_elapsed(calibration_start) < MATRIX_CALIBRATION_DURATION) {
    // Run the analog task to possibly update the ADC values
    analog_task();
    if (!matrix_take_frame())
      continue;

    for (uint32_t i = 0; i < NUM_KEYS; i++) {
      const uint16_t raw = matrix_analog_read(i);
      if (frames == 0)
        // The filter starts at the first reading instead of far away
        matrix_filter_seed(i, raw);
      else
        matrix_filter(i, matrix_spike_gate(i, raw));

      if (frames >= MATRIX_CALIBRATION_WARMUP_FRAMES &&
          key_matrix[i].adc_filtered < key_matrix[i].adc_rest_value)
        key_matrix[i].adc_rest_value = key_matrix[i].adc_filtered;
#if defined(MATRIX_NOISE_FLOOR)
      if (frames >= MATRIX_CALIBRATION_WARMUP_FRAMES &&
          key_matrix[i].adc_filtered > window_max[i])
        window_max[i] = key_matrix[i].adc_filtered;
#endif
    }
    frames++;
  }

  for (uint32_t i = 0; i < NUM_KEYS; i++) {
#if defined(MATRIX_NOISE_FLOOR)
    const uint32_t band =
        window_max[i] > key_matrix[i].adc_rest_value
            ? window_max[i] - key_matrix[i].adc_rest_value
            : 0;
    noise_floor[i] =
        (uint8_t)M_MIN(band * 2 + MATRIX_NOISE_FLOOR, MATRIX_NOISE_FLOOR_MAX);
    window_max[i] = 0;
#endif
    boot_rest[i] = key_matrix[i].adc_rest_value;
    key_matrix[i].adc_bottom_out_value =
        matrix_bottom_out_value(i, key_matrix[i].adc_rest_value);
  }
  matrix_find_held_keys();

  // The scan starts from a fresh frame, with clean tracking and save timers
  matrix_take_frame();
  matrix_columns_init();
  const uint32_t now = timer_read();
  window_start = now;
  last_active = now;
  save_pending = false;
}

#if defined(SOUL_SETTINGS_OFFSET)
// A key of the frame being worked on was pressed or moving down fast (Lowest
// point mode holds its save back while playing)
static bool frame_lp_active;
#endif

/**
 * @brief Start of a frame: the bump guard counts the fast keys of one frame
 */
static void matrix_frame_begin(void) {
#if defined(SOUL_SETTINGS_OFFSET)
  const uint32_t now_us = soul_now_us();
  soul_bump_begin(&soul_bump, now_us);
  // Neighbour shadow from the last frame (2.08)
  soul_scan_begin(now_us);
  frame_lp_active = false;
#endif
}

/**
 * @brief End of a frame: bump guard, Lowest point save, rest tracking and
 * the threshold save
 */
static void matrix_frame_end(void) {
#if defined(SOUL_SETTINGS_OFFSET) && SOUL_STATS
  soul_stats_frame();
#endif
#if defined(MATRIX_COMMON_MODE)
  // Half way to the median each frame, with half of the keys in use or
  // more at rest (a hand on the board is not the supply)
  uint32_t used = 0;
  for (uint32_t i = 0; i < NUM_KEYS; i++)
    used += key_matrix[i].adc_rest_value >= 64;
  if (cm_n >= 8 && cm_n * 2 >= used) {
    // Insertion sort
    for (uint32_t a = 1; a < cm_n; a++) {
      const int16_t v = cm_dev[a];
      uint32_t b = a;
      for (; b && cm_dev[b - 1] > v; b--)
        cm_dev[b] = cm_dev[b - 1];
      cm_dev[b] = v;
    }
    cm16 += cm_dev[cm_n / 2] * 8;
    if (cm16 > MATRIX_COMMON_MODE * 16)
      cm16 = MATRIX_COMMON_MODE * 16;
    if (cm16 < -MATRIX_COMMON_MODE * 16)
      cm16 = -MATRIX_COMMON_MODE * 16;
  }
  cm_n = 0;
#endif
#if defined(SOUL_SETTINGS_OFFSET)
  const uint32_t now_us = soul_now_us();
  soul_bump_end(&soul_bump, now_us);
  soul_lp_task(now_us, frame_lp_active);
#endif
  matrix_track(timer_read());
}

/**
 * @brief Work on one key's new reading
 *
 * @param i Key index
 * @param now_us When the reading was taken (Soul builds)
 * @param lowest Lowest point mode on (Soul builds)
 */
static void matrix_scan_key(uint32_t i, uint32_t now_us, bool lowest) {
  (void)now_us;
  (void)lowest;
#if defined(MATRIX_COMMON_MODE)
  // Off the common movement; keys at rest measure it for the next frame
  const int32_t rest_now = key_matrix[i].adc_rest_value;
  int32_t raw_cm = (int32_t)matrix_analog_read(i) - ((cm16 + 8) >> 4);
  raw_cm = raw_cm < 0 ? 0 : raw_cm > ADC_MAX_VALUE ? ADC_MAX_VALUE : raw_cm;
  const int32_t dev = raw_cm - rest_now;
  if (!key_matrix[i].is_pressed && rest_now >= 64 &&
      dev < MATRIX_COMMON_MODE && dev > -MATRIX_COMMON_MODE)
    cm_dev[cm_n++] = (int16_t)dev;
  const int32_t err = matrix_filter(i, matrix_spike_gate(i, (uint16_t)raw_cm));
#else
  const int32_t err =
      matrix_filter(i, matrix_spike_gate(i, matrix_analog_read(i)));
#endif
  const actuation_t *actuation = &CURRENT_PROFILE.actuation_map[i];

  matrix_learn_bottom_out(i, err);

  key_matrix[i].distance = adc_to_distance(key_matrix[i].adc_filtered,
                                           key_matrix[i].adc_rest_value,
                                           key_matrix[i].adc_bottom_out_value);

#if defined(SOUL_SETTINGS_OFFSET)
  const soul_key_t *soul = SOUL_KEY(i);
  const bool was_pressed = key_matrix[i].is_pressed;
  const uint8_t raw_distance = key_matrix[i].distance;
  // The firm point: the key's actuation point, or in Lowest point mode the
  // learned one (never later than the actuation point)
  uint8_t firm = actuation->actuation_point;
  soul_key_t lp_key;
  // Dynamic Keystroke turns Rapid Trigger off while the key is down; that
  // must leave Lowest point and Intent Trigger alone (only the Rapid Trigger
  // part goes), or the key flips between the two and chatters
  const bool rt_off = bitmap_get(rapid_trigger_disabled, i);
  const bool lp = lowest;
  if (lp) {
    lp_effective(soul, &soul_lp_learned[i], actuation->actuation_point,
                 &lp_key, &firm);
    soul = &lp_key;
  }
  // Key Print reads the travel before the dead zones (it learns the rest
  // wobble from it)
  if (soul_kp.running && (soul->flags & SOUL_KEY_PRINT))
    kp_feed(&soul_kp, (uint8_t)i, raw_distance, now_us);
  key_matrix[i].distance = soul_dead_zone(soul, key_matrix[i].distance);
#if defined(MATRIX_NOISE_FLOOR)
  if (key_matrix[i].adc_filtered <=
      key_matrix[i].adc_rest_value + noise_floor[i])
    key_matrix[i].distance = 0;
#endif

  const bool intent = soul_intent_on(soul);
  if (!intent) {
    if (intent_state[i].phase != INTENT_IDLE || intent_state[i].run ||
        intent_state[i].pressed) {
      // Intent Trigger was turned off: start clean next time (no fast run
      // carried over). The speed stays: it is kept up to date for every key
      // (the hold guard of Rapid Trigger below uses it)
      const soul_speed_t speed = intent_state[i].speed;
      intent_state[i] = (intent_state_t){0};
      intent_state[i].speed = speed;
    }
    soul_speed_feed(&intent_state[i].speed, raw_distance, now_us);
  }
  if (intent) {
    // Intent Trigger / Ultra Click decide the press for this key. The key's
    // actuation point is the firm point. If the key also has Rapid Trigger
    // on, its distances decide let-go and re-press once the key is down,
    // with its Continuous setting. The speed comes from the travel before
    // the dead zones. The result is an ordinary key press, so SOCD (Null
    // Bind), Key Print and everything after it see it like any other.
    key_matrix[i].key_dir = KEY_DIR_INACTIVE;
    // Only the firm point counts while the bump guard is on or a
    // neighbour much faster and deeper shadows this key (2.08); Lowest
    // point mode's strict steps confirm a fast press for longer
    const bool shadowed = soul_shadow_on(i);
    key_matrix[i].is_pressed = intent_step_cfm(
        &intent_state[i], soul, firm, rt_off ? 0 : actuation->rt_down,
        actuation->rt_up,
        // Lowest point mode: a press stays a press until the key is back
        // near the top or Rapid Trigger lets it go, whichever point it fired
        // at (a slow press fires at the learned firm point; rising back over
        // it while held gently is no let-go)
        lp || actuation->continuous, key_matrix[i].distance,
        raw_distance, now_us, soul_bump.active || shadowed,
        lp ? lp_confirm_us(&soul_lp_learned[i]) : INTENT_CONFIRM_US);
    if (!shadowed)
      soul_bump_note(&soul_bump, &intent_state[i]);
    if (lp) {
      if (lp_feed(&soul_lp_keys[i], &soul_lp_learned[i], raw_distance,
                  actuation->actuation_point, &intent_state[i], now_us))
        soul_lp_dirty = true;
      // Playing: a key down or moving down fast (a key at rest with a
      // stroke left open does not hold back the save)
      frame_lp_active |= intent_state[i].pressed || intent_state[i].run > 0;
    }
  } else
#endif
      if (bitmap_get(rapid_trigger_disabled, i) | (actuation->rt_down == 0)) {
    // Plain key: presses at the actuation point, lets go a little above
    // it (up to 6 units, at most half the point), so travel sitting on the
    // point cannot chatter
    const uint8_t ap = actuation->actuation_point;
    const uint8_t hysteresis = (uint8_t)M_MIN(6, ap / 2);
    key_matrix[i].key_dir = KEY_DIR_INACTIVE;
    key_matrix[i].is_pressed = key_matrix[i].is_pressed && hysteresis
                                   ? key_matrix[i].distance > ap - hysteresis
                                   : key_matrix[i].distance >= ap;
  } else {
    // Rapid Trigger. Every point is reached at exactly its distance (the
    // same >= as a plain key's actuation point): the first press at the
    // actuation point, a let-go after rising rt_up, a re-press after going
    // down rt_down, and the reset below the actuation point (Continuous: at
    // the very top)
    const uint8_t d = key_matrix[i].distance;
    const uint8_t ap = actuation->actuation_point;
    const bool at_reset = actuation->continuous ? d == 0 : d < ap;
    // While pressed, the reset point has the plain key's hysteresis (up to 6
    // units, at most half the point): a finger sitting on the actuation
    // point no longer chatters between press and reset (2.10)
    const bool at_reset_down =
        at_reset && (actuation->continuous || d + M_MIN(6, ap / 2) <= ap);
    const uint8_t rt_up =
        actuation->rt_up == 0 ? actuation->rt_down : actuation->rt_up;

    switch (key_matrix[i].key_dir) {
    case KEY_DIR_INACTIVE:
      if (d >= actuation->actuation_point && d > 0) {
        // Pressed down past actuation point
        key_matrix[i].extremum = key_matrix[i].distance;
        key_matrix[i].key_dir = KEY_DIR_DOWN;
        key_matrix[i].is_pressed = true;
#if defined(SOUL_SETTINGS_OFFSET)
        rt_down_us[i] = now_us;
#endif
      } else
        // Not pressed. A press left by Intent Trigger, Ultra Click or Lowest
        // point mode (or the plain key logic) when they were turned off under
        // a held key ends here, not at the next full press.
        key_matrix[i].is_pressed = false;
      break;

    case KEY_DIR_DOWN:
      if (at_reset_down) {
        // Released past reset point
        key_matrix[i].extremum = key_matrix[i].distance;
        key_matrix[i].key_dir = KEY_DIR_INACTIVE;
        key_matrix[i].is_pressed = false;
      } else if (
#if defined(SOUL_SETTINGS_OFFSET)
          // The hold guard: a key held down lets go on a real lift only
          soul_letgo(key_matrix[i].extremum, key_matrix[i].distance, rt_up,
                     intent_state[i].speed.last, 0,
                     now_us - rt_down_us[i] >= SOUL_HOLD_US)
#else
          key_matrix[i].distance + rt_up <= key_matrix[i].extremum
#endif
      ) {
        // Released by Rapid Trigger
        key_matrix[i].extremum = key_matrix[i].distance;
        key_matrix[i].key_dir = KEY_DIR_UP;
        key_matrix[i].is_pressed = false;
      } else if (key_matrix[i].distance > key_matrix[i].extremum)
        // Pressed down further
        key_matrix[i].extremum = key_matrix[i].distance;
      break;

    case KEY_DIR_UP:
      if (at_reset) {
        // Released past reset point
        key_matrix[i].extremum = key_matrix[i].distance;
        key_matrix[i].key_dir = KEY_DIR_INACTIVE;
        key_matrix[i].is_pressed = false;
      } else if (key_matrix[i].extremum + actuation->rt_down <=
                 key_matrix[i].distance) {
        // Pressed by Rapid Trigger
        key_matrix[i].extremum = key_matrix[i].distance;
        key_matrix[i].key_dir = KEY_DIR_DOWN;
        key_matrix[i].is_pressed = true;
#if defined(SOUL_SETTINGS_OFFSET)
        rt_down_us[i] = now_us;
#endif
      } else if (key_matrix[i].distance < key_matrix[i].extremum)
        // Released further
        key_matrix[i].extremum = key_matrix[i].distance;
      break;

    default:
      break;
    }
  }
#if defined(SOUL_SETTINGS_OFFSET)
  if (soul_kp.running && key_matrix[i].is_pressed != was_pressed)
    kp_logical(&soul_kp, (uint8_t)i, key_matrix[i].is_pressed,
               intent && intent_state[i].by_intent, now_us);
  // Neighbour shadow, per-key noise, the misclick key (reading before the
  // filter = filtered + err)
  soul_scan_key(i, (uint16_t)((int32_t)key_matrix[i].adc_filtered + err),
                raw_distance, was_pressed, intent, now_us);
#if SOUL_STATS
  if (key_matrix[i].is_pressed != was_pressed)
    soul_stats_change(now_us);
#endif
#endif
}

#if defined(ANALOG_HAS_COLUMN_SEQ)
// Work on each column as soon as the ADC has converted it, instead of on
// the whole frame after the last column: every key is looked at about half a
// frame sooner on average, and no key waits for the columns after its own.

#define MATRIX_MAX_COLUMNS ANALOG_MAX_COLUMNS
// Columns, 0 = whole frames only
static uint8_t col_count;
// Keys by column: those of column c are col_keys[col_start[c]] up to
// col_keys[col_start[c + 1] - 1]
static uint8_t col_keys[NUM_KEYS];
static uint8_t col_start[MATRIX_MAX_COLUMNS + 1];
// Conversion count of each column last worked on
static uint32_t col_seen[MATRIX_MAX_COLUMNS];
// The column that comes next
static uint8_t col_next;
// The driver has delivered columns (until then, whole frames)
static bool col_live;
#endif

/**
 * @brief Set up the work by column (if the ADC driver can tell columns
 * apart), starting from the readings there are now
 */
static void matrix_columns_init(void) {
#if defined(ANALOG_HAS_COLUMN_SEQ)
  col_count = 0;
  col_live = false;
  col_next = 0;
  const uint32_t n = analog_num_columns();
  if (n == 0 || n > MATRIX_MAX_COLUMNS)
    return;
  // Every key in exactly one column, or whole frames
  bitmap_t seen[M_DIV_CEIL(NUM_KEYS, 32)] = {0};
  uint8_t keys[NUM_KEYS];
  uint32_t total = 0;
  for (uint32_t c = 0; c < n; c++) {
    col_start[c] = (uint8_t)total;
    const uint32_t k = analog_column_keys(c, keys);
    for (uint32_t j = 0; j < k; j++) {
      if (keys[j] >= NUM_KEYS || bitmap_get(seen, keys[j]) || total >= NUM_KEYS)
        return;
      bitmap_set(seen, keys[j], true);
      col_keys[total++] = keys[j];
    }
    col_seen[c] = analog_column_seq(c);
  }
  if (total != NUM_KEYS)
    return;
  col_start[n] = (uint8_t)total;
  col_count = (uint8_t)n;
#endif
}

#if defined(ANALOG_HAS_COLUMN_SEQ)
/**
 * @brief Work on the columns converted since the last call, in order
 *
 * @return Whether there was a new column
 */
static bool matrix_scan_columns(void) {
  bool any = false;
#if defined(SOUL_SETTINGS_OFFSET)
  const bool lowest = soul_lowest_on();
  const uint32_t per_us = F_CPU / 1000000;
#else
  const bool lowest = false;
#endif
  if (analog_column_seq(col_next) - col_seen[col_next] >= 2) {
    // The main loop fell a frame or more behind (a flash erase, USB): start
    // after the newest column, so the columns go in the order they were read
    const uint32_t now = board_cycle_count();
    uint32_t newest = col_next, newest_age = UINT32_MAX;
    for (uint32_t c = 0; c < col_count; c++) {
      const uint32_t age = now - analog_column_cycles(c);
      if (age < newest_age) {
        newest_age = age;
        newest = c;
      }
    }
    col_next = (uint8_t)(newest + 1 == col_count ? 0 : newest + 1);
    if (col_next != 0)
      // The frame starts here: without a start, the bump guard counted
      // the fast keys of two part frames as one (and could trip for 40 ms)
      // and the neighbour shadow was a frame old (2.10)
      matrix_frame_begin();
  }
  // At most one frame: a column converted twice since is still worked on
  // once, with its newest readings
  for (uint32_t n = 0; n < col_count; n++) {
    const uint32_t c = col_next;
    const uint32_t seq = analog_column_seq(c);
    if (seq == col_seen[c])
      break;
    col_seen[c] = seq;
    any = true;
    if (c == 0)
      matrix_frame_begin();
    uint32_t now_us = 0;
#if defined(SOUL_SETTINGS_OFFSET)
    // Intent Trigger speeds use when the column was read, not when the main
    // loop got to it (the lighting or USB can hold it up)
    now_us = soul_now_us();
    const uint32_t age_us =
        (board_cycle_count() - analog_column_cycles(c)) / per_us;
    if (age_us < MATRIX_COLUMN_MAX_AGE_US)
      now_us -= age_us;
#endif
    for (uint32_t j = col_start[c]; j < col_start[c + 1]; j++)
      matrix_scan_key(col_keys[j], now_us, lowest);
#if defined(SOUL_SETTINGS_OFFSET) && SOUL_STATS
    soul_stats_columns(1);
#endif
    if (c == col_count - 1u)
      matrix_frame_end();
    col_next = (uint8_t)(c + 1 == col_count ? 0 : c + 1);
  }
  return any;
}
#endif

#if defined(ANALOG_HAS_HEALTH)
/**
 * @brief The ADC has stopped delivering: let go of every key
 *
 * Every reading is stale, so a key held when the frames stopped would stay
 * held for as long as they stay away. Once frames come back, a key still
 * down presses again like any new press.
 */
static void matrix_release_stale(void) {
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    key_matrix[i].is_pressed = false;
    key_matrix[i].key_dir = KEY_DIR_INACTIVE;
    key_matrix[i].extremum = key_matrix[i].distance;
#if defined(SOUL_SETTINGS_OFFSET)
    const soul_speed_t speed = intent_state[i].speed;
    intent_state[i] = (intent_state_t){0};
    intent_state[i].speed = speed;
#endif
  }
}
#endif

bool matrix_scan(void) {
#if defined(SOUL_SETTINGS_OFFSET) && SOUL_STATS
  soul_stats_pass();
#endif
#if defined(ANALOG_HAS_HEALTH)
  static bool released;
  if (analog_stalled()) {
    if (!released)
      matrix_release_stale();
    released = true;
    return false;
  }
  released = false;
#endif
#if defined(ANALOG_HAS_COLUMN_SEQ)
  if (col_count) {
    if (matrix_scan_columns()) {
      col_live = true;
      return true;
    }
    if (col_live)
      return false;
    // No column has come in yet (or the driver only counts frames): whole
    // frames until one does
  }
#endif
  // Nothing new from the ADC: the keys keep their state, and everything timed
  // from the key travel (filter, Rapid Trigger, Intent Trigger speeds) only
  // sees real frames, whatever the speed of the main loop
  if (!matrix_take_frame())
    return false;

  matrix_frame_begin();
#if defined(SOUL_SETTINGS_OFFSET)
  const uint32_t now_us = soul_now_us();
  // Lowest point mode: every key plays with what it has learned
  const bool lowest = soul_lowest_on();
#else
  const uint32_t now_us = 0;
  const bool lowest = false;
#endif
  for (uint32_t i = 0; i < NUM_KEYS; i++)
    matrix_scan_key(i, now_us, lowest);
#if defined(SOUL_SETTINGS_OFFSET) && SOUL_STATS
  // A whole frame at once: every column in it (1 for a driver without
  // columns)
#if defined(ANALOG_HAS_COLUMN_SEQ)
  soul_stats_columns(analog_num_columns() ? analog_num_columns() : 1);
#else
  soul_stats_columns(1);
#endif
#endif
  matrix_frame_end();
  return true;
}

#if defined(BOOTMAGIC_KEY)
void matrix_bootmagic(void) {
  // (On a board-block build the key comes from the block)
  if (BOOTMAGIC_KEY >= NUM_KEYS)
    return;
#if defined(BOOTMAGIC_REL_MARGIN)
  // Compare with the other keys' rest level, so the check does not depend on
  // this board's absolute sensor levels
  // Only keys in use: on a board-block build the unused key slots read 0,
  // and counting them dragged the average down until Esc at rest looked
  // held (every start went to the updater)
  uint32_t sum = 0, n = 0;
  for (uint32_t i = 0; i < NUM_KEYS; i++)
    if (i != BOOTMAGIC_KEY && key_matrix[i].adc_rest_value != 0) {
      sum += key_matrix[i].adc_rest_value;
      n++;
    }
  if (n < 2)
    return;
  const uint32_t avg_rest = sum / n;
  if (key_matrix[BOOTMAGIC_KEY].adc_filtered >= avg_rest + BOOTMAGIC_REL_MARGIN)
#else
  if (key_matrix[BOOTMAGIC_KEY].adc_filtered >= BOOTMAGIC_MIN_ADC)
#endif
    // Held while plugging in. Release it before the bootloader takes over;
    // a replug starts the firmware again.
    board_enter_bootloader();
}
#endif

void matrix_disable_rapid_trigger(uint8_t key, bool disable) {
  bitmap_set(rapid_trigger_disabled, key, disable);
}

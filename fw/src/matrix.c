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

// Exponential moving average (EMA) filter
#define EMA(x, y)                                                              \
  (((uint32_t)(x) +                                                            \
    ((uint32_t)(y) * ((1 << MATRIX_EMA_ALPHA_EXPONENT) - 1))) >>               \
   MATRIX_EMA_ALPHA_EXPONENT)

__attribute__((always_inline)) static inline uint16_t
matrix_analog_read(uint8_t key) {
#if defined(MATRIX_INVERT_ADC_VALUES)
  return ADC_MAX_VALUE - analog_read(key);
#else
  return analog_read(key);
#endif
}

__attribute__((always_inline)) static inline uint16_t
matrix_bottom_out_value(uint8_t key, uint16_t rest_value) {
  return M_MIN(rest_value +
                   M_MAX(eeconfig->calibration.initial_bottom_out_threshold,
                         eeconfig->bottom_out_threshold[key]),
               ADC_MAX_VALUE);
}

key_state_t key_matrix[NUM_KEYS];

#if defined(SOUL_SETTINGS_OFFSET)
intent_state_t intent_state[NUM_KEYS];
#endif

// Bitmap for tracking which keys have Rapid Trigger disabled
static bitmap_t rapid_trigger_disabled[] = MAKE_BITMAP(NUM_KEYS);

void matrix_init(void) { matrix_recalibrate(false); }

void matrix_recalibrate(bool reset_bottom_out_threshold) {
  if (reset_bottom_out_threshold) {
    uint16_t bottom_out_threshold[NUM_KEYS] = {0};
    EECONFIG_WRITE(bottom_out_threshold, bottom_out_threshold);
  }

  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    key_matrix[i].adc_filtered = eeconfig->calibration.initial_rest_value;
    key_matrix[i].adc_rest_value = eeconfig->calibration.initial_rest_value;
    key_matrix[i].adc_bottom_out_value =
        matrix_bottom_out_value(i, eeconfig->calibration.initial_rest_value);
    key_matrix[i].distance = 0;
    key_matrix[i].extremum = 0;
    key_matrix[i].key_dir = KEY_DIR_INACTIVE;
    key_matrix[i].is_pressed = false;
  }

  // We only calibrate the rest value. The bottom-out value will be updated
  // during the scan process.
  const uint32_t calibration_start = timer_read();
  while (timer_elapsed(calibration_start) < MATRIX_CALIBRATION_DURATION) {
    // Run the analog task to possibly update the ADC values
    analog_task();

    for (uint32_t i = 0; i < NUM_KEYS; i++) {
      const uint16_t new_adc_filtered =
          EMA(matrix_analog_read(i), key_matrix[i].adc_filtered);

      key_matrix[i].adc_filtered = new_adc_filtered;

      if (new_adc_filtered + MATRIX_CALIBRATION_EPSILON <=
          key_matrix[i].adc_rest_value)
        // Only update the rest value if the new value is smaller and the
        // difference is at least the calibration epsilon
        key_matrix[i].adc_rest_value = new_adc_filtered;

      // Update the bottom-out value to be the minimum bottom-out value based on
      // the updated rest value
      key_matrix[i].adc_bottom_out_value =
          matrix_bottom_out_value(i, key_matrix[i].adc_rest_value);
    }
  }
}

void matrix_scan(void) {
#if defined(SOUL_SETTINGS_OFFSET)
  const uint32_t now_us = soul_now_us();
  soul_bump_begin(&soul_bump, now_us);
  // Lowest point mode: every key plays with what it has learned
  const bool lowest = soul_lowest_on();
  bool lp_active = false;
#endif
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    const uint16_t new_adc_filtered =
        EMA(matrix_analog_read(i), key_matrix[i].adc_filtered);
    const actuation_t *actuation = &CURRENT_PROFILE.actuation_map[i];

    key_matrix[i].adc_filtered = new_adc_filtered;

    if (new_adc_filtered >=
        key_matrix[i].adc_bottom_out_value + MATRIX_CALIBRATION_EPSILON)
      // Only update the bottom-out value if the new value is larger and the
      // difference is at least the calibration epsilon.
      key_matrix[i].adc_bottom_out_value = new_adc_filtered;

    key_matrix[i].distance =
        adc_to_distance(new_adc_filtered, key_matrix[i].adc_rest_value,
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

    const bool intent = soul_intent_on(soul);
    if (!intent && (intent_state[i].phase != INTENT_IDLE ||
                    intent_state[i].run || intent_state[i].speed.count)) {
      // Intent Trigger was turned off: start clean next time (no old speed
      // samples or fast run carried over)
      intent_state[i] = (intent_state_t){0};
    }
    if (intent) {
      // Intent Trigger / Ultra Click decide the press for this key. The key's
      // actuation point is the firm point. If the key also has Rapid Trigger
      // on, its distances decide let-go and re-press once the key is down,
      // with its Continuous setting. The speed comes from the travel before
      // the dead zones. The result is an ordinary key press, so SOCD (Null
      // Bind), Key Print and everything after it see it like any other.
      key_matrix[i].key_dir = KEY_DIR_INACTIVE;
      key_matrix[i].is_pressed = intent_step_rt(
          &intent_state[i], soul, firm, rt_off ? 0 : actuation->rt_down,
          actuation->rt_up, actuation->continuous, key_matrix[i].distance,
          raw_distance, now_us, soul_bump.active);
      soul_bump_note(&soul_bump, &intent_state[i]);
      if (lp) {
        if (lp_feed(&soul_lp_keys[i], &soul_lp_learned[i], raw_distance,
                    actuation->actuation_point, &intent_state[i], now_us))
          soul_lp_dirty = true;
        // Playing: a key down or moving down fast (a key at rest with a
        // stroke left open does not hold back the save)
        lp_active |= intent_state[i].pressed || intent_state[i].run > 0;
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
      key_matrix[i].is_pressed =
          key_matrix[i].is_pressed && hysteresis
              ? key_matrix[i].distance > ap - hysteresis
              : key_matrix[i].distance >= ap;
    } else {
      const uint8_t reset_point =
          actuation->continuous ? 0 : actuation->actuation_point;
      const uint8_t rt_up =
          actuation->rt_up == 0 ? actuation->rt_down : actuation->rt_up;

      switch (key_matrix[i].key_dir) {
      case KEY_DIR_INACTIVE:
        if (key_matrix[i].distance > actuation->actuation_point) {
          // Pressed down past actuation point
          key_matrix[i].extremum = key_matrix[i].distance;
          key_matrix[i].key_dir = KEY_DIR_DOWN;
          key_matrix[i].is_pressed = true;
        }
        break;

      case KEY_DIR_DOWN:
        if (key_matrix[i].distance <= reset_point) {
          // Released past reset point
          key_matrix[i].extremum = key_matrix[i].distance;
          key_matrix[i].key_dir = KEY_DIR_INACTIVE;
          key_matrix[i].is_pressed = false;
        } else if (key_matrix[i].distance + rt_up < key_matrix[i].extremum) {
          // Released by Rapid Trigger
          key_matrix[i].extremum = key_matrix[i].distance;
          key_matrix[i].key_dir = KEY_DIR_UP;
          key_matrix[i].is_pressed = false;
        } else if (key_matrix[i].distance > key_matrix[i].extremum)
          // Pressed down further
          key_matrix[i].extremum = key_matrix[i].distance;
        break;

      case KEY_DIR_UP:
        if (key_matrix[i].distance <= reset_point) {
          // Released past reset point
          key_matrix[i].extremum = key_matrix[i].distance;
          key_matrix[i].key_dir = KEY_DIR_INACTIVE;
          key_matrix[i].is_pressed = false;
        } else if (key_matrix[i].extremum + actuation->rt_down <
                   key_matrix[i].distance) {
          // Pressed by Rapid Trigger
          key_matrix[i].extremum = key_matrix[i].distance;
          key_matrix[i].key_dir = KEY_DIR_DOWN;
          key_matrix[i].is_pressed = true;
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
#endif
  }
#if defined(SOUL_SETTINGS_OFFSET)
  soul_bump_end(&soul_bump, now_us);
  soul_lp_task(now_us, lp_active);
#endif
}

#if defined(BOOTMAGIC_KEY)
void matrix_bootmagic(void) {
  // (On a board-block build the key comes from the block)
  if (BOOTMAGIC_KEY >= NUM_KEYS)
    return;
#if defined(BOOTMAGIC_REL_MARGIN)
  // Compare with the other keys' rest level, so the check does not depend on
  // this board's absolute sensor levels
  uint32_t sum = 0;
  for (uint32_t i = 0; i < NUM_KEYS; i++)
    if (i != BOOTMAGIC_KEY)
      sum += key_matrix[i].adc_rest_value;
  const uint32_t avg_rest = sum / (NUM_KEYS - 1);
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

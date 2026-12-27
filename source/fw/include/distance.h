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
// The travel curve
//--------------------------------------------------------------------+
//
// Every magnet's field grows faster the closer it comes, so the reading is
// not the travel. Between a key's rest (n = 0) and its bottom (n = 1023)
//
//   distance = 255 log(1 + k n / 1023) / log(1 + k)
//
// with one number k a switch type (0.03-0.09 mm off for every magnet tried,
// core/bench/switch_curves.py). k = 8.488 is libhmk's fit to GEON Raw HE
// switches: the table every build had up to 3.0, number for number
// (core/test_travel.c). Another k comes from the owner's pick (command 0xBD).
// It is worked out, not looked up: a table a curve is 1 KB of flash.

#define DISTANCE_LUT_SIZE 1024

#if defined(DISTANCE_LUT_HEADER)
// A board-specific table (keyboard config.h), used until a switch is picked
#include DISTANCE_LUT_HEADER
_Static_assert(M_ARRAY_SIZE(distance_lut) == DISTANCE_LUT_SIZE,
               "Invalid distance lookup table size");
#endif

typedef struct {
  uint32_t k;     // k / 1023, 2^24 = 1 (0 = the board's own table)
  uint32_t scale; // 255 / log2(1 + k), 2^23 for the log2's 2^-15
} distance_curve_t;

// 32768 log2(1 + i / 64)
static const uint16_t distance_log2[65] = {
    0, 733, 1455, 2166, 2866, 3556, 4236, 4907, 5568, 6220,
    6863, 7498, 8124, 8742, 9352, 9954, 10549, 11136, 11716, 12289,
    12855, 13415, 13968, 14514, 15055, 15589, 16117, 16639, 17156, 17667,
    18173, 18673, 19168, 19658, 20143, 20623, 21098, 21568, 22034, 22495,
    22952, 23404, 23852, 24296, 24736, 25172, 25604, 26031, 26455, 26876,
    27292, 27705, 28114, 28520, 28922, 29321, 29717, 30109, 30498, 30884,
    31267, 31647, 32024, 32397, 32768,
};

__attribute__((always_inline)) static inline uint32_t
distance_log(uint32_t v) {
  // v = 2^24 and more
  const uint32_t z = (uint32_t)__builtin_clz(v), m = v << (z + 1);
  const uint16_t *const t = &distance_log2[m >> 26];
  return ((7u - z) << 15) + t[0] +
         (((uint32_t)(t[1] - t[0]) * ((m >> 10) & 0xFFFFu)) >> 16);
}

/**
 * @brief Set up a curve
 *
 * @param k8 k in eighths, 0 = the standard one
 */
__attribute__((noinline, unused)) static distance_curve_t
distance_curve(uint32_t k8) {
  distance_curve_t c;
#if defined(DISTANCE_LUT_HEADER)
  if (!k8)
    return (distance_curve_t){0, 0};
#endif
  // (libhmk's table ends at 1024, not 1023)
  c.k = k8 ? k8 * 2050u : 139213u;
  c.scale = (255u << 23) / distance_log((1u << 24) + c.k * (k8 ? 1023u : 1024u));
  return c;
}

__attribute__((always_inline)) static inline uint8_t
distance_at(distance_curve_t c, uint32_t n) {
#if defined(DISTANCE_LUT_HEADER)
  if (!c.k)
    return distance_lut[n];
#endif
  return (uint8_t)((distance_log((1u << 24) + c.k * n) * c.scale +
                    (1u << 22)) >> 23);
}

/**
 * @brief Convert ADC value to distance in the range [0, 255]
 *
 * This function assumes that the following invariant holds:
 *
 * @param adc ADC value
 * @param adc_rest_value ADC value when the key is fully released
 * @param adc_bottom_out_value ADC value when the key is fully pressed
 * @param c The switches' curve
 *
 * @return Distance in the range [0, 255]
 */
__attribute__((always_inline)) static inline uint8_t
adc_to_distance(uint16_t adc, uint16_t adc_rest_value,
                uint16_t adc_bottom_out_value, distance_curve_t c) {
  // Handle edge cases. This is necessary since we no longer update the rest
  // value during the runtime and the bottom-out value can be lower than the
  // ADC value if their difference is less than the calibration epsilon.
  if ((adc <= adc_rest_value) | (adc_rest_value >= adc_bottom_out_value))
    return 0;
  if (adc >= adc_bottom_out_value)
    return 255;

  // Normalize ADC value to the range [0, LUT_SIZE - 1]
  const uint32_t normalized = (uint32_t)(adc - adc_rest_value) *
                              (uint32_t)(DISTANCE_LUT_SIZE - 1) /
                              (uint32_t)(adc_bottom_out_value - adc_rest_value);

  return distance_at(c, normalized);
}
